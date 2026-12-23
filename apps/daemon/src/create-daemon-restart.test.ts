import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test, vi } from 'vitest';

import { updateDaemonRig } from '../test/update-daemon-rig.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// A real clean stop and start with children in different states (ADR 0042 § 12): closing an agent
// stores its session idle, so only the stop's own record says what was cut off. The fake agent
// replays a captured turn that leaves a background task open, and hangs on a text starting `hang`.

const fixture = join(import.meta.dirname, '../test/fixtures/claude/background-task.jsonl');
const compaction = join(import.meta.dirname, '../test/fixtures/claude/compact-manual.jsonl');
const { boot, restart, call, untilEvent } = updateDaemonRig;
// For a wait on a new agent's turn, on a loaded machine.
const patient = { timeout: 10_000 };
const director = { name: 'director', manager: true };

afterEach(async () => {
  await updateDaemonRig.stop();
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_HANG_PREFIX'];
  delete process.env['FLUX_FAKE_STEP_FILE'];
  delete process.env['FLUX_FAKE_INPUTS_FILE'];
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
  const inbox = () => {
    const db = new DatabaseSync(join(config.dataDir, 'flux.sqlite'), { readOnly: true });
    const rows = db
      .prepare('SELECT child, kind, waking, text FROM inbox WHERE manager = ? ORDER BY rowid')
      .all(manager);
    db.close();
    return rows.map((r) => [r['child'], r['kind'], r['waking'], r['text']] as const);
  };
  // Whether the session's latest turn has ended since its last message.
  const ended = (session: string): boolean => {
    const db = new DatabaseSync(join(config.dataDir, 'flux.sqlite'), { readOnly: true });
    const last = db
      .prepare(
        `SELECT type FROM events WHERE session = ? AND type IN ('msg.user', 'turn.ended')
          ORDER BY seq DESC LIMIT 1`,
      )
      .get(session);
    db.close();
    return last?.['type'] === 'turn.ended';
  };
  const entries = () =>
    inbox().flatMap(([child, , waking, text]) =>
      String(text).includes('daemon restarted') ? [[child, waking, text]] : [],
    );
  return { config, task, turn, entries, inbox, ended, sent };
};

// The next start is a self-update's: its marker names what the stop recorded.
const updatedTo = (dataDir: string): void => {
  const sessions = selfUpdateMarker.consumeStop(dataDir);
  selfUpdateMarker.writeStop(dataDir, new Date(), sessions);
  selfUpdateMarker.write(dataDir, new Date(), { from: '2.0.1', to: '2.0.2', sessions });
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
  updatedTo(config.dataDir);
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

test('a child that resumed itself and ends without a report wakes its manager', async () => {
  const { config, task, turn, inbox, ended, sent } = await stopped();
  updatedTo(config.dataDir);
  await restart(config);
  const ends = () => inbox().filter(([, kind]) => kind === 'stopped');
  await vi.waitFor(() => {
    expect(ends()).toContainEqual([task, 'stopped', 1, expect.any(String)]);
    expect(sent(turn).at(-1)).toContain('carry on with the task you were on');
    expect(ended(turn)).toBe(true);
  }, patient);
  // The operator's own turn is still theirs.
  expect(ends().some(([child]) => child === turn)).toBe(false);
});

test('a child that resumed itself and reports has the report routed by its kind', async () => {
  const { config, task, inbox } = await stopped();
  updatedTo(config.dataDir);
  // The resumed turn stays open until the test closes it.
  const steps = join(config.dataDir, 'steps');
  process.env['FLUX_FAKE_FIXTURE'] = compaction;
  process.env['FLUX_FAKE_HANG_PREFIX'] = 'Flux:';
  process.env['FLUX_FAKE_STEP_FILE'] = steps;
  const inputs = join(config.dataDir, 'inputs');
  process.env['FLUX_FAKE_INPUTS_FILE'] = inputs;
  await restart(config);
  // Read by the agent, so its turn is open and it is watching for the step.
  await vi.waitFor(() => {
    expect(readFileSync(inputs, 'utf8')).toContain('Start again the ones you still need.');
  }, patient);
  const report = { kind: 'done', status: 'the build is green', needs: 'none', next: 'nothing' };
  const answer = await updateDaemonRig.control({ type: 'report', session: task, ...report });
  expect(answer).toEqual({ ok: true, result: {} });
  appendFileSync(steps, 'close\n');
  await vi.waitFor(() => {
    expect(inbox()).toContainEqual([
      task,
      'done',
      1,
      expect.stringContaining('the build is green'),
    ]);
  }, patient);
});
