import { connect } from 'node:net';
import { join } from 'node:path';

import type { Daemon } from '../src/create-daemon.ts';
import { createDaemon } from '../src/create-daemon.ts';
import { openDatabase } from '../src/open-database.ts';
import type { Stores } from '../src/open-stores.ts';
import { openStores } from '../src/open-stores.ts';
import type { PendingPush } from '../src/push-pending-store.ts';
import type { DaemonDevice } from './daemon-device.ts';
import { daemonDevice } from './daemon-device.ts';
import type { FakeRelay } from './fake-relay.ts';
import { startFakeRelay } from './fake-relay.ts';
import { frameRouter } from './frame-router.ts';
import type { FrameRouter } from './frame-router.ts';
import { tempRepo } from './temp-repo.ts';

// A real daemon over the fake relay, for the push schedule's wiring (create-daemon-pushes.test.ts):
// its periodic tick counted rather than run, the stores a test seeds before the start, the
// pending pushes read back, and the control socket a local script or an agent's tool uses.

const fake = join(import.meta.dirname, 'fake-claude.ts');
const fixture = join(import.meta.dirname, 'fixtures/claude/session-two-turns.jsonl');

// What a test seeds in the daemon's database before it starts.
export type PushSeed = (stores: Stores) => void;

export interface PushDaemon {
  repo: string;
  // Every pending push, whenever it is due.
  rows: () => PendingPush[];
  // How often the periodic tick was started and stopped.
  timer: { started: number; stopped: number };
}

export interface PushDaemonRig extends DaemonDevice {
  // `seed` runs against the daemon's database after it is opened and before the daemon starts.
  setup: (seed?: PushSeed) => Promise<PushDaemon>;
  // One request on the control socket and its one-line reply.
  control: (request: object) => Promise<unknown>;
  stop: () => Promise<void>;
  close: () => Promise<void>;
}

interface State {
  relay: FakeRelay;
  frames: FrameRouter;
  daemon: Daemon;
}

const started = async (s: Partial<State>, seed: PushSeed): Promise<PushDaemon> => {
  const { root, repos, repo } = await tempRepo();
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const relay = await startFakeRelay();
  s.relay = relay;
  s.frames = frameRouter(relay.nextFrame);
  const timer = { started: 0, stopped: 0 };
  const dataDir = join(root, 'data');
  const daemon = await createDaemon({
    dataDir,
    relayUrl: relay.url,
    reposDir: repos,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: fake,
    piCommand: 'no-such-binary-anywhere',
    opencodeCommand: 'no-such-binary-anywhere',
    claudeDir: join(root, 'claude'),
    home: root,
    pushEvery: () => {
      timer.started += 1;
      return () => {
        timer.stopped += 1;
      };
    },
  });
  s.daemon = daemon;
  const stores = openStores(openDatabase(join(dataDir, 'flux.sqlite')), repos, join(root, 'att'));
  seed(stores);
  await daemon.start();
  await relay.host();
  const rows = (): PendingPush[] => stores.push.pending.due(Number.MAX_SAFE_INTEGER);
  return { repo, rows, timer };
};

const control =
  (daemon: () => Daemon) =>
  (request: object): Promise<unknown> =>
    new Promise((resolve) => {
      const client = connect(daemon().controlSocket, () => {
        client.write(`${JSON.stringify(request)}\n`);
      });
      client.once('data', (chunk: Buffer) => {
        client.end();
        resolve(JSON.parse(chunk.toString()));
      });
    });

export const pushDaemonRig = (): PushDaemonRig => {
  const s: Partial<State> = {};
  const need = <K extends keyof State>(key: K): State[K] => {
    const value = s[key];
    if (value === undefined) throw new Error(`no ${key}: call setup first`);
    return value;
  };
  const daemon = () => need('daemon');
  return {
    setup: (seed = () => {}) => started(s, seed),
    control: control(daemon),
    stop: () => daemon().stop(),
    close: async () => {
      await daemon().stop();
      await need('relay').close();
      delete process.env['FLUX_FAKE_FIXTURE'];
    },
    ...daemonDevice({ daemon, relay: () => need('relay'), frames: () => need('frames') }),
  };
};
