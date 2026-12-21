import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test } from 'vitest';

import { daemonDevice } from '../test/daemon-device.ts';
import type { FakeRelay } from '../test/fake-relay.ts';
import { startFakeRelay } from '../test/fake-relay.ts';
import type { FrameRouter } from '../test/frame-router.ts';
import { frameRouter } from '../test/frame-router.ts';
import { tempRepo } from '../test/temp-repo.ts';
import type { Daemon } from './create-daemon.ts';
import { createDaemon } from './create-daemon.ts';

// The chain gate end to end (ADR 0042 § 1): on by default, where a `chain` Agent's session lists
// as `chain`, and off through `DaemonConfig.chainGate`, where `chainAgents` is refused over the wire.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixtures = join(import.meta.dirname, '../test/fixtures/claude');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_HANG_PREFIX'];
});

const setup = async (chainGate?: boolean) => {
  const { root, repos, repo } = await tempRepo();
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
  const d = await device();
  await pair(d);
  return { d, repo, root };
};

const { device, call, pair, untilEvent } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const director = { name: 'director', manager: true };

test('with the gate off a daemon refuses chainAgents and lists sessions without tree fields', async () => {
  const { d, repo } = await setup(false);
  await expect(
    call(d, 'settings.set', { agents: [director], chainAgents: ['director'] }),
  ).rejects.toThrow('bad_params');
  expect(await call(d, 'settings.get', {})).not.toHaveProperty('chainAgents');
  await expect(call(d, 'sessions.release', {})).rejects.toThrow('bad_params');
  const summary = await call(d, 'sessions.create', { repo, branch: 'flux/c0', harness: 'claude' });
  for (const key of ['parent', 'chain', 'down']) expect(summary).not.toHaveProperty(key);
});

test('a default daemon, its gate on, opens a chain session for a chain Agent', async () => {
  const { d, repo } = await setup();
  const saved = await call(d, 'settings.set', { agents: [director], chainAgents: ['director'] });
  expect(saved).toMatchObject({ chainAgents: ['director'] });
  const summary = await call(d, 'sessions.create', {
    repo,
    branch: 'flux/c1',
    harness: 'claude',
    agent: 'director',
  });
  expect(summary).toMatchObject({ chain: true });
  const listed = (await call(d, 'sessions.list', {})) as { chain?: boolean }[];
  expect(listed).toMatchObject([{ chain: true }]);
});

// The router end to end (ADR 0042 § 5, § 22 R1): an operator turn on a Builder under the field
// Director leaves the Director a note, logged as `routed` on the Builder and sent to devices.
test('with the gate on an operator turn on a routed Builder is routed to its manager', async () => {
  process.env['FLUX_FAKE_FIXTURE'] = join(fixtures, 'session-two-turns.jsonl');
  const { d, repo } = await setup(true);
  await call(d, 'settings.set', { agents: [director], chainAgents: ['director'] });
  const create = async (branch: string, extra: object) =>
    (await call(d, 'sessions.create', { repo, branch, harness: 'claude', ...extra })) as {
      session: string;
    };
  const fm = await create('flux/fm', { agent: 'director' });
  const cap = await create('flux/cap', { parent: fm.session });
  await call(d, 'agent.send', { session: cap.session, text: 'go' });
  const routed = await untilEvent(d, 'routed');
  expect(routed).toMatchObject({
    event: { session: cap.session, payload: { target: fm.session, kind: 'note', waking: false } },
  });
  // The operator's send held the Builder (§ 5); "release" ends the hold, and "resume all" is taken.
  await expect(call(d, 'sessions.release', { session: cap.session })).resolves.toEqual({});
  await expect(call(d, 'sessions.release', {})).resolves.toEqual({});
  await expect(call(d, 'sessions.release', { session: 'nope' })).rejects.toThrow('not_found');
});

// The operator hold end to end (ADR 0042 § 5): interrupting a routed Builder's running turn holds
// it, shown as the `held` chip; the operator's next send makes it a send's hold, which shows none.
test('with the gate on an operator interrupt holds a Builder, and their send moves the hold on', async () => {
  process.env['FLUX_FAKE_FIXTURE'] = join(fixtures, 'session-two-turns.jsonl');
  process.env['FLUX_FAKE_HANG_PREFIX'] = 'wait';
  const { d, repo, root } = await setup(true);
  await call(d, 'settings.set', { agents: [director], chainAgents: ['director'] });
  const create = async (branch: string, extra: object) =>
    (await call(d, 'sessions.create', { repo, branch, harness: 'claude', ...extra })) as {
      session: string;
    };
  const fm = await create('flux/fm', { agent: 'director' });
  const cap = await create('flux/cap', { parent: fm.session });
  // The hold's row, read beside the daemon.
  const kind = (): unknown => {
    const db = new DatabaseSync(join(root, 'data', 'flux.sqlite'), { readOnly: true });
    const row = db.prepare('SELECT kind FROM operator_holds WHERE session = ?').get(cap.session);
    db.close();
    return row?.['kind'];
  };
  const chip = async (): Promise<unknown> => {
    const list = (await call(d, 'sessions.list', {})) as { session: string; attention?: string }[];
    return list.find((s) => s.session === cap.session)?.attention;
  };
  await call(d, 'agent.send', { session: cap.session, text: 'wait for me' });
  await call(d, 'agent.interrupt', { session: cap.session });
  expect([await chip(), kind()]).toEqual(['held', 'interrupt']);
  await call(d, 'agent.send', { session: cap.session, text: 'go' });
  expect([await chip(), kind()]).toEqual([expect.not.stringMatching(/^held$/u), 'send']);
});
