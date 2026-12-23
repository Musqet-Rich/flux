import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test, vi } from 'vitest';

import { updateDaemonRig } from '../test/update-daemon-rig.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// A real clean stop and start with children in different states (ADR 0042 § 12): closing an agent
// stores its session idle, so only the stop's own record says what was cut off. The fake agent
// replays a captured turn that leaves a background task open, and hangs on a text starting `hang`.

const fixture = join(import.meta.dirname, '../test/fixtures/claude/background-task.jsonl');
const { boot, restart, call, untilEvent } = updateDaemonRig;
const director = { name: 'director', manager: true };

afterEach(async () => {
  await updateDaemonRig.stop();
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_HANG_PREFIX'];
});

// A Lead with one child cut off mid-turn, one idle with a background task and one never sent
// anything; the daemon is then stopped.
const stopped = async () => {
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  process.env['FLUX_FAKE_HANG_PREFIX'] = 'hang';
  const { config, d, repo, sent } = await boot();
  await call(d, 'settings.set', { agents: [director], chainAgents: ['director'] });
  const create = async (branch: string, extra: object): Promise<string> => {
    const params = { repo, branch, harness: 'claude', ...extra };
    return ((await call(d, 'sessions.create', params)) as { session: string }).session;
  };
  const top = await create('m', { agent: 'director' });
  const manager = await create('lead', { parent: top });
  const task = await create('task', { parent: manager });
  const turn = await create('turn', { parent: manager });
  await create('quiet', { parent: manager });
  await call(d, 'agent.send', { session: task, text: 'go' });
  await untilEvent(d, 'turn.ended');
  await call(d, 'agent.send', { session: turn, text: 'hang on' });
  await updateDaemonRig.daemon().stop();
  const entries = () => {
    const db = new DatabaseSync(join(config.dataDir, 'flux.sqlite'), { readOnly: true });
    const rows = db
      .prepare(
        `SELECT child, kind, waking, text FROM inbox
          WHERE manager = ? AND text LIKE '%daemon restarted%' ORDER BY rowid`,
      )
      .all(manager);
    db.close();
    return rows.map((r) => [r['child'], r['waking'], r['text']]);
  };
  return { config, task, turn, entries, sent };
};

test('an ordinary stop and start tells the manager of each child it cut off, once', async () => {
  const { config, task, turn, entries } = await stopped();
  await restart(config);
  expect(entries()).toEqual([
    [task, 0, expect.stringMatching(/it has not been told.*Stopped with it: \S/u)],
    [turn, 0, expect.stringMatching(/during its turn; it has not been told/u)],
  ]);
  await updateDaemonRig.daemon().stop();
  await restart(config);
  expect(entries()).toHaveLength(2);
});

test('after a self-update the stopped task wakes the manager, and both children resume themselves', async () => {
  const { config, task, turn, entries, sent } = await stopped();
  const sessions = selfUpdateMarker.consumeStop(config.dataDir);
  selfUpdateMarker.writeStop(config.dataDir, new Date(), sessions);
  selfUpdateMarker.write(config.dataDir, new Date(), { from: '2.0.1', to: '2.0.2', sessions });
  await restart(config);
  expect(entries()).toEqual([
    [task, 1, expect.stringContaining('it was told and is resuming by itself')],
    [turn, 0, expect.stringMatching(/during its turn; it was told/u)],
  ]);
  await vi.waitFor(() => {
    expect(sent(task).at(-1)).toContain('Start again the ones you still need.');
    expect(sent(turn).at(-1)).toContain('carry on with the task you were on');
  });
});
