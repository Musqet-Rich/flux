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

// The Preview tab's URL over the wire (ADR 0044, protocol.md § 7 `sessions.setPreview`): set,
// logged as `session.preview` for every device, listed on the summary, kept by a daemon started
// again on the same data dir, cleared with null, and refused when the URL or the session is wrong.

// A lane's dev server on the shared tailnet, through Tailscale Serve on its own port.
const servedUrl = 'https://box.tail1234.ts.net:5173';

let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
});

// A fresh relay each time, so a daemon started again joins one with no socket left from before.
const start = async (dataDir: string, reposDir: string): Promise<void> => {
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  daemon = await createDaemon({
    dataDir,
    relayUrl: relay.url,
    reposDir,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: join(import.meta.dirname, '../test/fake-claude.ts'),
    piCommand: 'no-such-binary-anywhere',
    opencodeCommand: 'no-such-binary-anywhere',
    claudeDir: join(dataDir, 'claude'),
    home: dataDir,
  });
  await daemon.start();
  await relay.host();
};

const { device, call, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const setup = async () => {
  const { root, repos, repo } = await tempRepo();
  const dataDir = join(root, 'data');
  await start(dataDir, repos);
  const d = await device();
  await pair(d);
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  return { d, session: created.session, dataDir, repos };
};

const summaries = async (d: Awaited<ReturnType<typeof device>>) =>
  (await call(d, 'sessions.list', {})) as { previewUrl?: string }[];

test('sessions.setPreview logs the URL, lists it, and a restarted daemon still has it', async () => {
  const { d, session, dataDir, repos } = await setup();
  expect(await call(d, 'sessions.setPreview', { session, url: servedUrl })).toEqual({});
  const { events } = (await call(d, 'events.sync', { session, since: 0 })) as {
    events: { type: string; payload: unknown }[];
  };
  expect(events.at(-1)).toMatchObject({ type: 'session.preview', payload: { url: servedUrl } });
  expect((await summaries(d))[0]?.previewUrl).toBe(servedUrl);
  await daemon.stop();
  await relay.close();
  await start(dataDir, repos);
  const back = await device(d.keys);
  const hello = (await call(back, 'hello', { protocol: 2 })) as {
    preview?: boolean;
    sessions: { previewUrl?: string }[];
  };
  expect(hello.preview).toBe(true);
  expect(hello.sessions[0]?.previewUrl).toBe(servedUrl);
  await call(back, 'sessions.setPreview', { session, url: null });
  expect((await summaries(back))[0]).not.toHaveProperty('previewUrl');
});

test('sessions.setPreview refuses a bad URL, an unknown session and an archived one', async () => {
  const { d, session } = await setup();
  await expect(
    call(d, 'sessions.setPreview', { session, url: 'javascript:alert(1)' }),
  ).rejects.toThrow('bad_params');
  await expect(call(d, 'sessions.setPreview', { session: 'nope', url: servedUrl })).rejects.toThrow(
    'not_found',
  );
  await call(d, 'sessions.archive', { session });
  await expect(call(d, 'sessions.setPreview', { session, url: servedUrl })).rejects.toThrow(
    `bad_params: session ${session} is archived`,
  );
  expect((await summaries(d))[0]).not.toHaveProperty('previewUrl');
});
