import type { Wire } from '@flux/protocol';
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

// The account at the wire: the daemon's reader is asked at the spawn and again with the agent's
// `rate_limit` reading; a `/login` in between (the reader's answer changing) sends
// `session.account` ahead of the event, so a device folds the reading under the new account, and
// the summary carries the account with its usage.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
const alice = { kind: 'oauth', email: 'alice@example.com' };
const bob = { kind: 'oauth', email: 'bob@example.com', org: 'Example Org' };
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
});

// Logged in as alice for the spawn, as bob from then on.
const logins = (): (() => typeof alice) => {
  const queue = [alice];
  return () => queue.shift() ?? bob;
};

const setup = async () => {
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
    claudeAccount: logins(),
  });
  await daemon.start();
  await relay.host();
  return { repo };
};

const { device, call, untilMatch, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const bobOrReading = (m: Wire): boolean =>
  (m.kind === 'ephemeral' &&
    m.data.type === 'session.account' &&
    m.data.account?.email === bob.email) ||
  (m.kind === 'event' && m.event.type === 'rate_limit');

test('a /login seen at a reading reaches the device before the reading, and the list', async () => {
  const { repo } = await setup();
  const d = await device();
  await pair(d);
  const { session } = (await call(d, 'sessions.create', {
    repo,
    branch: 'flux/acct',
    harness: 'claude',
  })) as { session: string };
  await call(d, 'agent.send', { session, text: 'go' });
  const first = await untilMatch(d, bobOrReading);
  expect(first).toMatchObject({ kind: 'ephemeral', data: { session, account: bob } });
  expect(await untilMatch(d, bobOrReading)).toMatchObject({ event: { type: 'rate_limit' } });
  const listed = (await call(d, 'sessions.list', {})) as { session: string }[];
  expect(listed.find((s) => s.session === session)).toMatchObject({
    account: bob,
    usage: [{ name: 'five_hour' }, { name: 'seven_day' }, { name: 'seven_day_overage_included' }],
  });
});
