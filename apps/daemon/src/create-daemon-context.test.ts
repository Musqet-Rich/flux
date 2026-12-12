import type { Wire } from '@flux/protocol';
import { bytes } from '@flux/protocol';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { daemonDevice } from '../test/daemon-device.ts';
import type { FakeRelay } from '../test/fake-relay.ts';
import { startFakeRelay } from '../test/fake-relay.ts';
import type { FrameRouter } from '../test/frame-router.ts';
import { frameRouter } from '../test/frame-router.ts';
import { tempRepo } from '../test/temp-repo.ts';
import type { Daemon } from './create-daemon.ts';
import { createDaemon } from './create-daemon.ts';

// Context size at the wire (ADR 0042 § 20): the size on `turn.ended` and the summary, the
// `context` flag on `hello`, the thresholds in settings, and a threshold change sending every
// session with a size its `session.context` frame. Also the alert stamp on live frames (§ 13),
// and the tree flags on `hello` (§ 17), sent only while the chain gate is open.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const setup = async (chainGate?: boolean) => {
  const { root, repos, repo } = await tempRepo();
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  daemon = await createDaemon({
    dataDir: join(root, 'data'),
    relayUrl: relay.url,
    reposDir: repos,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: fake,
    piCommand: 'no-such-binary-anywhere',
    opencodeCommand: 'no-such-binary-anywhere',
    claudeDir: join(root, 'claude'),
    home: root,
    ...(chainGate === undefined ? {} : { chainGate }),
  });
  await daemon.start();
  await relay.host();
  return { repo };
};

const { device, call, untilEvent, untilMatch, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const isContextFrame = (m: Wire): boolean =>
  m.kind === 'ephemeral' && m.data.type === 'session.context';

const isResult =
  (id: string) =>
  (m: Wire): boolean =>
    m.kind === 'rpc.result' && m.id === id;

test('a turn carries its size; a threshold change re-levels and tells the devices', async () => {
  const { repo } = await setup();
  const d = await device();
  await pair(d);
  expect(await call(d, 'hello', { protocol: 2 })).toMatchObject({ context: true });
  const { session } = (await call(d, 'sessions.create', {
    repo,
    branch: 'flux/ctx',
    harness: 'claude',
  })) as { session: string };
  await call(d, 'agent.send', { session, text: 'go' });
  // The fixture's last main-agent call before its first `result` (input + cache).
  expect(await untilEvent(d, 'turn.ended')).toMatchObject({
    event: { payload: { contextTokens: 22_646 } },
  });
  expect(await call(d, 'sessions.list', {})).toContainEqual(
    expect.objectContaining({ session, contextTokens: 22_646, contextLevel: 'ok' }),
  );
  await expect(call(d, 'settings.set', { flux: { contextRedTokens: 140_000 } })).rejects.toThrow(
    'bad_params',
  );
  // Sent by hand, so the frame that comes before the result is seen rather than skipped.
  const id = crypto.randomUUID();
  const rpc: Wire = {
    kind: 'rpc',
    id,
    method: 'settings.set',
    params: { flux: { contextHighTokens: 60_000, contextRedTokens: 200_000 } },
  };
  relay.send(await d.channel.seal(bytes.fromUtf8(JSON.stringify(rpc))));
  expect(await untilMatch(d, isContextFrame)).toEqual({
    kind: 'ephemeral',
    data: { type: 'session.context', session, contextTokens: 22_646, contextLevel: 'ok' },
  });
  expect(await untilMatch(d, isResult(id))).toMatchObject({
    ok: true,
    result: { flux: { contextHighTokens: 60_000, contextRedTokens: 200_000 } },
  });
});

const isIdle = (m: Wire): boolean =>
  m.kind === 'event' && JSON.stringify(m.event.payload) === JSON.stringify({ state: 'idle' });

// ADR 0042 § 13: the notifier stamps the live frame of an event it would push for, whether or
// not any device subscribed, and the stamp never reaches the log, so replayed history never rings.
// With the chain gate on, as by default, a flat session pushes as before and lists no tree field.
test('a live frame worth a push carries the alert stamp, and replay never does', async () => {
  const { repo } = await setup();
  const d = await device();
  await pair(d);
  expect(await call(d, 'hello', { protocol: 2 })).toMatchObject({ alerts: true });
  // An idle is progress, pushed only once the operator turns it on (ADR 0060 § 3.4).
  await call(d, 'settings.set', { flux: { notifyOnIdle: true } });
  const { session } = (await call(d, 'sessions.create', {
    repo,
    branch: 'flux/alerts',
    harness: 'claude',
  })) as { session: string };
  await call(d, 'agent.send', { session, text: 'go' });
  expect(await untilEvent(d, 'turn.ended')).not.toHaveProperty('alert');
  expect(await untilMatch(d, isIdle)).toMatchObject({ kind: 'event', alert: true });
  const [listed] = (await call(d, 'sessions.list', {})) as Record<string, unknown>[];
  expect([listed?.['parent'], listed?.['chain'], listed?.['down']]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  const replay = await call(d, 'events.sync', { session, since: 0 });
  expect(JSON.stringify(replay)).not.toContain('"alert"');
});

test.each([
  [false, {}],
  [true, { attention: true, hierarchy: true }],
])('with the chain gate open: %s, hello carries %j of the tree flags', async (gate, flags) => {
  await setup(gate);
  const d = await device();
  await pair(d);
  const hello = (await call(d, 'hello', { protocol: 2 })) as Record<string, unknown>;
  expect({ attention: hello['attention'], hierarchy: hello['hierarchy'] }).toEqual({
    attention: undefined,
    hierarchy: undefined,
    ...flags,
  });
});
