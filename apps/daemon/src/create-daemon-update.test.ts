import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { daemonDevice } from '../test/daemon-device.ts';
import type { FakeRelay } from '../test/fake-relay.ts';
import { startFakeRelay } from '../test/fake-relay.ts';
import type { FrameRouter } from '../test/frame-router.ts';
import { frameRouter } from '../test/frame-router.ts';
import { tempRepo } from '../test/temp-repo.ts';
import type { Daemon } from './create-daemon.ts';
import { createDaemon } from './create-daemon.ts';
import { createEventLog } from './create-event-log.ts';
import { openDatabase } from './open-database.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// ADR 0048 at the composition root: the start after a graceful self-update tells each session the
// marker names, as the box, what the update stopped; an archived one is left alone.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
});

const configFor = (root: string, repos: string) => ({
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

const { device, call, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

test('the start after a self-update tells each session it stopped, once', async () => {
  const { root, repos, repo } = await tempRepo();
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  daemon = await createDaemon(configFor(root, repos));
  await daemon.start();
  await relay.host();
  const d = await device();
  await pair(d);
  const create = async (branch: string): Promise<string> =>
    ((await call(d, 'sessions.create', { repo, branch, harness: 'claude' })) as { session: string })
      .session;
  const told = await create('a');
  const archived = await create('b');
  await call(d, 'sessions.archive', { session: archived });
  await daemon.stop();
  const dataDir = join(root, 'data');
  const sessions = [
    { session: told, tasks: [{ description: 'npm run dev' }], asking: false },
    { session: archived, tasks: [], asking: false },
  ];
  selfUpdateMarker.write(dataDir, new Date(), { from: '1.5.0', to: '9.9.9', sessions });
  daemon = await createDaemon(configFor(root, repos));
  await daemon.start();
  const log = createEventLog({ db: openDatabase(join(dataDir, 'flux.sqlite')) });
  const sent = (session: string) =>
    log
      .read(session, 0)
      .events.filter((e) => e.type === 'msg.user')
      .map((e) => (e.payload as { text: string }).text);
  const [text] = await vi.waitFor(() => {
    const found = sent(told);
    expect(found).toHaveLength(1);
    return found;
  });
  expect(text).toMatch(/^Flux: Flux was updated from 1\.5\.0 to \S+, and the restart stopped/u);
  expect(text).toContain('- npm run dev');
  expect(sent(archived)).toEqual([]);
});
