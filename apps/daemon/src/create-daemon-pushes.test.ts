import { connect } from 'node:net';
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
import { openDatabase } from './open-database.ts';
import type { PendingPush } from './push-pending-store.ts';
import { pushPendingStore } from './push-pending-store.ts';

// The push schedule (ADR 0060 § 2) as the daemon wires it: a device's write and a device showing
// the session drop its waiting pushes, a local script makes the operator active, and the tick
// runs from the start, sending what fell due while the daemon was down, until the stop.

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

// `seed` runs against the daemon's database after it is opened and before the daemon starts.
const setup = async (seed: (pending: ReturnType<typeof pushPendingStore>) => void = () => {}) => {
  const { root, repos, repo } = await tempRepo();
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  const timer = { started: 0, stopped: 0 };
  const dataDir = join(root, 'data');
  daemon = await createDaemon({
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
  const pending = pushPendingStore(openDatabase(join(dataDir, 'flux.sqlite')));
  seed(pending);
  await daemon.start();
  await relay.host();
  // Every row, whenever it is due.
  const rows = (): PendingPush[] => pending.due(Number.MAX_SAFE_INTEGER);
  return { repo, rows, timer };
};

const { device, call, untilEvent, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

// One request on the control socket and its one-line reply, as a local script or an agent's
// tool sends it.
const control = (request: object): Promise<unknown> =>
  new Promise((resolve) => {
    const client = connect(daemon.controlSocket, () => {
      client.write(`${JSON.stringify(request)}\n`);
    });
    client.once('data', (chunk: Buffer) => {
      client.end();
      resolve(JSON.parse(chunk.toString()));
    });
  });

// A paired device and a session with a "needs you" push from its agent: the operator being
// inactive, the push went at once and its reminder waits.
const withNeeds = async () => {
  const t = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 2 });
  const { session } = (await call(d, 'sessions.create', {
    repo: t.repo,
    branch: 'flux/pushes',
    harness: 'claude',
  })) as { session: string };
  await control({ type: 'notify', session, level: 'blocked', summary: 'which schema?' });
  expect(t.rows().map((r) => [r.session, r.step])).toEqual([[session, 'reminder']]);
  return { ...t, d, session };
};

test("a device's write to the session drops its waiting push", async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'agent.send', { session, text: 'the second one' });
  expect(rows()).toEqual([]);
  await untilEvent(d, 'turn.ended');
});

test('a device showing the session drops its waiting push; another session keeps it', async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'presence.set', { session: 'elsewhere' });
  expect(rows()).toHaveLength(1);
  await call(d, 'presence.set', { session });
  expect(rows()).toEqual([]);
});

test('a local script makes the operator active, so a "needs you" push is held', async () => {
  const { session, rows } = await withNeeds();
  await control({ type: 'script.sessions' });
  await control({ type: 'notify', session, level: 'blocked', summary: 'and the index?' });
  expect(rows().map((r) => [r.message.summary, r.step])).toEqual([
    ['and the index?', 'push'],
    ['which schema?', 'reminder'],
  ]);
});

test('a push due while the daemon was down goes at start; the stop stops the tick', async () => {
  const { rows, timer } = await setup((pending) => {
    pending.put({
      session: 's1',
      seq: 4,
      cls: 'needs',
      // Long past, as after a daemon down for days.
      arrived: 1,
      due: 1,
      step: 'push',
      message: { session: 's1', type: 'notify', summary: 'which schema?' },
    });
  });
  expect(rows().map((r) => r.step)).toEqual(['reminder']);
  expect(timer).toEqual({ started: 1, stopped: 0 });
  // Stopping is idempotent, so the stop after the test is harmless.
  await daemon.stop();
  expect(timer).toEqual({ started: 1, stopped: 1 });
});
