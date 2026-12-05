import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { updateDaemonRig } from '../test/update-daemon-rig.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// ADR 0048 at the composition root: the update reads every logged event and every agent exit,
// warns a busy session before the swap, and the start after it tells each session it stopped, as
// the box; an archived one is left alone. The fake agent replays a captured turn that leaves a
// background task open, and its next turn, which ends it.

const fixture = join(import.meta.dirname, '../test/fixtures/claude/background-task.jsonl');
const { target, boot, restart, call, untilEvent } = updateDaemonRig;

afterEach(async () => {
  await updateDaemonRig.stop();
  delete process.env['FLUX_FAKE_FIXTURE'];
});

test('a session with a background task open is warned, and told after the restart', async () => {
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const { config, d, create, sent, exited } = await boot();
  const session = await create('a');
  await call(d, 'agent.send', { session, text: 'go' });
  await untilEvent(d, 'turn.ended');
  await call(d, 'daemon.update', { version: target });
  // The warning's turn ends the task, so the update goes ahead without the cap.
  expect(await exited).toBe(0);
  expect(sent(session)).toEqual(['go', expect.stringMatching(/^Flux: Flux will update from /u)]);
  await restart(config);
  const [text] = await vi.waitFor(() => {
    const found = sent(session).slice(2);
    expect(found).toHaveLength(1);
    return found;
  });
  // The restarted daemon is this test's build, whatever the release said.
  expect(text).toMatch(/^Flux: Flux was updated from \S+ to \S+, and the restart stopped/u);
  expect(text).toContain('Otherwise end your turn.');
});

test('an agent closed by an archive is neither waited for nor named', async () => {
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const { config, d, create, exited } = await boot();
  const session = await create('a');
  await call(d, 'agent.send', { session, text: 'go' });
  await untilEvent(d, 'turn.ended');
  await call(d, 'sessions.archive', { session });
  await call(d, 'daemon.update', { version: target });
  expect(await exited).toBe(0);
  const updated = selfUpdateMarker.consume(config.dataDir, new Date());
  expect(updated?.sessions).toEqual([]);
});

test('the start after a self-update tells each session it stopped, once', async () => {
  const { config, d, create, sent } = await boot();
  const told = await create('a');
  const archived = await create('b');
  await call(d, 'sessions.archive', { session: archived });
  await updateDaemonRig.daemon().stop();
  const sessions = [
    {
      session: told,
      tasks: [{ description: 'npm run dev' }],
      asking: false,
      idle: false,
      running: false,
    },
    { session: archived, tasks: [], asking: false, idle: false, running: false },
  ];
  selfUpdateMarker.write(config.dataDir, new Date(), { from: '1.5.0', to: target, sessions });
  await restart(config);
  const [text] = await vi.waitFor(() => {
    const found = sent(told);
    expect(found).toHaveLength(1);
    return found;
  });
  expect(text).toMatch(/^Flux: Flux was updated from 1\.5\.0 to \S+, and the restart stopped/u);
  expect(text).toContain('- npm run dev');
  expect(sent(archived)).toEqual([]);
});
