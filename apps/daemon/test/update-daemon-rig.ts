import { join } from 'node:path';

import type { Daemon, DaemonConfig } from '../src/create-daemon.ts';
import { createDaemon } from '../src/create-daemon.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { openDatabase } from '../src/open-database.ts';
import { controlRequest } from './control-request.ts';
import { daemonDevice } from './daemon-device.ts';
import type { FakeRelay } from './fake-relay.ts';
import { startFakeRelay } from './fake-relay.ts';
import type { FrameRouter } from './frame-router.ts';
import { frameRouter } from './frame-router.ts';
import { signedRelease } from './signed-release.ts';
import { tempRepo } from './temp-repo.ts';

// A daemon that can self-update to `target` without the network (ADR 0048 tests): its release is
// signed for the test, its exit is caught (`exited`), and `sent` reads a session's `msg.user` rows
// from the log. The fake agent replays FLUX_FAKE_FIXTURE when set.

const fake = join(import.meta.dirname, 'fake-claude.ts');
const target = '99.0.0';
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

const { device, call, pair, untilEvent } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const boot = async () => {
  const { root, repos, repo } = await tempRepo();
  const exited = Promise.withResolvers<number>();
  const config: DaemonConfig = {
    dataDir: join(root, 'data'),
    relayUrl: '',
    reposDir: repos,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: fake,
    piCommand: 'no-such-binary-anywhere',
    opencodeCommand: 'no-such-binary-anywhere',
    claudeDir: join(root, 'claude'),
    home: root,
    distDir: await signedRelease.distDir(),
    update: {
      fetch: signedRelease.fetch(signedRelease.assets(target)),
      keys: signedRelease.trusted,
      exit: (code) => {
        exited.resolve(code);
      },
    },
  };
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  config.relayUrl = relay.url;
  daemon = await createDaemon(config);
  await daemon.start();
  await relay.host();
  const d = await device();
  await pair(d);
  const create = async (branch: string): Promise<string> =>
    ((await call(d, 'sessions.create', { repo, branch, harness: 'claude' })) as { session: string })
      .session;
  const log = createEventLog({ db: openDatabase(join(config.dataDir, 'flux.sqlite')) });
  const sent = (session: string) =>
    log
      .read(session, 0)
      .events.filter((e) => e.type === 'msg.user')
      .map((e) => (e.payload as { text: string }).text);
  return { config, d, repo, create, sent, exited: exited.promise };
};

// The daemon a start after the update runs: a new one on the same data directory.
const restart = async (config: DaemonConfig): Promise<void> => {
  daemon = await createDaemon(config);
  await daemon.start();
};

const stop = async (): Promise<void> => {
  await daemon.stop();
  await relay.close();
};

export const updateDaemonRig = {
  target,
  boot,
  restart,
  stop,
  call,
  untilEvent,
  control: controlRequest(() => daemon),
  daemon: (): Daemon => daemon,
};
