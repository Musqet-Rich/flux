import type { Ephemeral } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { PsRow } from './ps-table.ts';
import { createProcessRegistry } from './create-process-registry.ts';

// The registry over a process table the test writes: members kept between samples while their pid
// and start time live, signalled only by an archive (`stopSession`) or `process.stop`, and never a
// pid that now names a process with another start time.

const early = 'Mon Dec 21 05:00:00 2026';
const late = 'Mon Dec 21 06:00:00 2026';
const daemonPid = 50;
const proc = (pid: number, ppid: number, lstart = early, command = `job ${pid}`): PsRow => ({
  pid,
  ppid,
  pgid: pid,
  lstart,
  command,
});

const noop = (): void => {};

// The pids of each `process` frame.
const pids = (frames: Ephemeral[]): number[][] =>
  frames.map((f) => (f.type === 'process' ? f.processes.map((p) => p.pid) : []));

// `hold` keeps a sample's answer back until it settles; `onWait` runs in the grace and `onKill`
// after each SIGKILL.
const newHooks = () => ({
  hold: Promise.resolve(),
  onWait: (): Promise<void> => Promise.resolve(),
  onKill: noop,
});

const setup = (live: string[] = ['a', 'b']) => {
  const table = { rows: [] as PsRow[], markers: new Map<number, string>() };
  const signals: string[] = [];
  const frames: Ephemeral[] = [];
  const samples = { count: 0 };
  const hooks = newHooks();
  let tick = noop;
  const registry = createProcessRegistry({
    sample: () => {
      samples.count += 1;
      const taken = { rows: [...table.rows], markers: new Map(table.markers) };
      return hooks.hold.then(() => taken);
    },
    listing: () => Promise.resolve([...table.rows]),
    sessions: () => live,
    daemonPid,
    fluxEntry: '/flux-mcp.mjs',
    graceMs: 10,
    kill: (pid, signal) => {
      signals.push(`${signal} ${pid}`);
      // A SIGTERM ends a process unless it is the stubborn one, 66.
      if (signal === 'SIGKILL' || pid !== 66) table.rows = table.rows.filter((r) => r.pid !== pid);
      if (signal === 'SIGKILL') hooks.onKill();
    },
    wait: () => hooks.onWait(),
    every: (next) => {
      tick = next;
      return () => {
        tick = noop;
      };
    },
  });
  const active = { now: false };
  const emitEphemeral = (f: Ephemeral): void => {
    frames.push(f);
  };
  registry.connect({ emitEphemeral, active: () => active.now });
  const add = (row: PsRow, session?: string): void => {
    table.rows.push(row);
    if (session !== undefined) table.markers.set(row.pid, session);
  };
  const runTick = (): void => {
    tick();
  };
  return { registry, table, signals, frames, samples, add, active, hooks, tick: runTick };
};

test('a member stays listed after its agent exits, and goes when it does', async () => {
  const { registry, table, add, frames } = setup();
  add(proc(10, daemonPid), 'a');
  add(proc(11, 10));
  add(proc(12, 1), 'a');
  expect((await registry.list('a')).map((p) => p.pid)).toEqual([11, 12]);
  // The agent and its shell are gone; the job is the session's still.
  table.rows = table.rows.filter((r) => r.pid === 12);
  expect((await registry.list('a')).map((p) => p.pid)).toEqual([12]);
  table.rows = [];
  expect(await registry.list('a')).toEqual([]);
  expect(pids(frames)).toEqual([[11, 12], [12], []]);
});

test('an unread environment keeps a member it once had, while its pid and start time live', async () => {
  const { registry, table, add } = setup();
  add(proc(12, 1), 'a');
  await registry.refresh();
  table.markers.clear();
  expect((await registry.list('a')).map((p) => p.pid)).toEqual([12]);
  // The pid now names another process.
  table.rows = [proc(12, 1, late)];
  expect(await registry.list('a')).toEqual([]);
});

test('archiving stops each live member, then SIGKILLs one still running, and leaves one gone alone', async () => {
  const { registry, table, add, signals, frames } = setup();
  add(proc(12, 1), 'a');
  add(proc(66, 1), 'a');
  add(proc(77, 1), 'a');
  add(proc(13, 1), 'b');
  await registry.refresh();
  // 77 exits before the archive; its pid is taken by a process with another start time.
  table.rows = table.rows.filter((r) => r.pid !== 77);
  table.markers.delete(77);
  add(proc(77, 1, late));
  add(proc(14, 1), 'a');
  await registry.stopSession('a');
  expect(signals).toEqual(['SIGTERM 12', 'SIGTERM 14', 'SIGTERM 66', 'SIGKILL 66']);
  expect(table.rows.map((r) => r.pid)).toEqual([13, 77]);
  expect(frames.at(-1)).toEqual({ type: 'process', session: 'a', processes: [] });
  expect((await registry.list('b')).map((p) => p.pid)).toEqual([13]);
});

test('a sample taken in the grace and answered after the archive records nothing again', async () => {
  const { registry, add, frames, hooks } = setup();
  add(proc(66, 1), 'a');
  await registry.refresh();
  // A tick in the grace samples the stubborn 66 alive; its answer comes once the SIGKILL landed.
  hooks.onWait = () => {
    hooks.hold = new Promise((resolve) => {
      hooks.onKill = resolve;
    });
    void registry.refresh();
    return Promise.resolve();
  };
  await registry.stopSession('a');
  await registry.refresh();
  expect(pids(frames)).toEqual([[66], []]);
});

test('a pid reused with another start time between the sample and the signal is never signalled', async () => {
  const { registry, table, add, signals } = setup();
  add(proc(12, 1), 'a');
  await registry.refresh();
  table.rows = [proc(12, 1, late)];
  table.markers.clear();
  // Recorded under the session until a sample says otherwise; the check before the signal does.
  await registry.stopOne('a', 12);
  expect(signals).toEqual([]);
});

test('process.stop refuses a pid not recorded under the named session', async () => {
  const { registry, add, signals } = setup();
  add(proc(12, 1), 'a');
  add(proc(13, 1), 'b');
  await registry.refresh();
  await expect(registry.stopOne('a', 13)).rejects.toThrow(/no process 13 is recorded/u);
  await expect(registry.stopOne('a', daemonPid)).rejects.toThrow(/not_found|no process/u);
  await registry.stopOne('a', 12);
  expect(signals).toEqual(['SIGTERM 12']);
});

test('a process without the marker and outside every tree is not listed', async () => {
  const { registry, add } = setup();
  add(proc(10, daemonPid), 'a');
  add(proc(20, 1));
  add(proc(21, 10, early, 'node /flux-mcp.mjs --managed'), 'a');
  expect(await registry.list('a')).toEqual([]);
});

test('an archived session owns nothing: its members go at the next sample', async () => {
  const live = ['a'];
  const { registry, add, frames } = setup(live);
  add(proc(12, 1), 'a');
  await registry.refresh();
  live.pop();
  await registry.refresh();
  expect(frames.at(-1)).toEqual({ type: 'process', session: 'a', processes: [] });
});

test('the timer samples only while a session runs or members are kept; overlapping calls share one', async () => {
  const { registry, samples, active, add, tick } = setup();
  registry.start();
  tick();
  expect(samples.count).toBe(0);
  active.now = true;
  add(proc(12, 1), 'a');
  tick();
  await registry.refresh();
  expect(samples.count).toBe(1);
  active.now = false;
  tick();
  await registry.refresh();
  expect(samples.count).toBe(2);
  registry.stop();
  tick();
  expect(samples.count).toBe(2);
});
