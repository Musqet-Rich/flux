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
import { mcpControl } from './mcp-control.ts';

// The daemon's session wait (manager/wait-target.ts) on a whole daemon, as `flux send --wait`
// (script.wait) asks for it over the real control socket straight after a send: its event fan-out
// wakes the wait, and the archive op wakes it.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_HANG_PREFIX'];
});

const { device, call, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const setup = async () => {
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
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
  });
  await daemon.start();
  await relay.host();
  const d = await device();
  await pair(d);
  await call(d, 'settings.set', { agents: [{ name: 'boss', manager: true }] });
  const create = async (branch: string, extra: object) =>
    (await call(d, 'sessions.create', { repo, branch, harness: 'claude', ...extra })) as {
      session: string;
    };
  const mgr = await create('flux/mgr', { agent: 'boss' });
  const kid = await create('flux/kid', {});
  return { d, mgr: mgr.session, kid: kid.session, control: mcpControl(daemon.controlSocket) };
};

const sent = async (
  control: ReturnType<typeof mcpControl>,
  mgr: string,
  kid: string,
  text: string,
) =>
  ((await control({ type: 'session.send', session: mgr, target: kid, text })) as { seq: number })
    .seq;

test('a send then a wait at once: the wait returns when that turn has ended', async () => {
  const { mgr, kid, control } = await setup();
  const after = await sent(control, mgr, kid, 'go');
  const answer = await control({ type: 'script.wait', target: kid, after });
  expect(answer).toMatchObject({ outcome: 'met', state: 'idle', dropped: false });
});

test('archiving the session ends a wait on it early, before its close reads as idle', async () => {
  process.env['FLUX_FAKE_HANG_PREFIX'] = 'hang';
  const { d, mgr, kid, control } = await setup();
  // A turn that never ends: only the archive can end the wait.
  const after = await sent(control, mgr, kid, 'hang on');
  const waiting = control({ type: 'script.wait', target: kid, after });
  await call(d, 'sessions.archive', { session: kid });
  // The archive closes the agent first; that idle wakes nothing until the archive is done.
  await expect(waiting).resolves.toMatchObject({ outcome: 'archived' });
});
