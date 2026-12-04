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

// The chain gate end to end (ADR 0042 § 1): off by default, so `chainAgents` is refused over the
// wire, and on through `DaemonConfig.chainGate`, where a `chain` Agent's session lists as `chain`.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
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
  return { d, repo };
};

const { device, call, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const marshal = { name: 'marshal', manager: true };

test('a default daemon refuses chainAgents and lists sessions without tree fields', async () => {
  const { d, repo } = await setup();
  await expect(
    call(d, 'settings.set', { agents: [marshal], chainAgents: ['marshal'] }),
  ).rejects.toThrow('bad_params');
  expect(await call(d, 'settings.get', {})).not.toHaveProperty('chainAgents');
  const summary = await call(d, 'sessions.create', { repo, branch: 'flux/c0', harness: 'claude' });
  for (const key of ['parent', 'chain', 'down']) expect(summary).not.toHaveProperty(key);
});

test('with the gate on a chain Agent opens a chain session', async () => {
  const { d, repo } = await setup(true);
  const saved = await call(d, 'settings.set', { agents: [marshal], chainAgents: ['marshal'] });
  expect(saved).toMatchObject({ chainAgents: ['marshal'] });
  const summary = await call(d, 'sessions.create', {
    repo,
    branch: 'flux/c1',
    harness: 'claude',
    agent: 'marshal',
  });
  expect(summary).toMatchObject({ chain: true });
  const listed = (await call(d, 'sessions.list', {})) as { chain?: boolean }[];
  expect(listed).toMatchObject([{ chain: true }]);
});
