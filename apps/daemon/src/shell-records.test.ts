import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { PsRow } from './processes/ps-table.ts';
import type { ShellRecord } from './shell-records.ts';
import { shellRecords } from './shell-records.ts';

// What a killed daemon left running is ended at the next start, and nothing else is: each way a
// process can fail to be the command is a row of its own.

const started = 'Mon Dec 21 05:41:59 2026';
const at = new Date(2026, 11, 21, 5, 41, 59).getTime();
const record: ShellRecord = { runId: 'run-1', pid: 700, from: at + 400, to: at + 420 };
const leader: PsRow = { pid: 700, ppid: 1, pgid: 700, lstart: started, command: 'sh -c x' };

const rig = (rows: PsRow[], markers: [number, string][] = [], records = [record]) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'flux-shell-records-'));
  const killed: number[] = [];
  let samples = 0;
  const open = shellRecords.open(dataDir, {
    sample: () => {
      samples += 1;
      return Promise.resolve({ rows, markers: new Map(markers) });
    },
    kill: (pid) => {
      killed.push(pid);
    },
  });
  for (const one of records) open.add(one);
  const files = (): string[] => readdirSync(join(dataDir, 'shell-runs'));
  return { dataDir, open, killed, files, samples: () => samples };
};

test("a command left running is ended, by its shell's pid and start", async () => {
  const { open, killed, files } = rig([leader]);
  expect(await open.endLeft()).toEqual(['run-1']);
  expect(killed).toEqual([-700]);
  expect(files()).toEqual([]);
});

test('a pid used again by another process is left alone', async () => {
  const later = { ...leader, lstart: 'Mon Dec 21 05:42:01 2026' };
  const earlier = { ...leader, lstart: 'Mon Dec 21 05:41:58 2026' };
  const member = { ...leader, pgid: 650 };
  const unread = { ...leader, lstart: '' };
  const rigs = [later, earlier, member, unread].map((row) => rig([row]));
  const ended = await Promise.all(rigs.map(({ open }) => open.endLeft()));
  expect(ended).toEqual([[], [], [], []]);
  expect(rigs.flatMap(({ killed }) => killed)).toEqual([]);
  expect(rigs.flatMap(({ files }) => files())).toEqual([]);
});

test("what a command left without its shell is ended by the run's id, and only by that", async () => {
  const child = { ...leader, pid: 701, lstart: 'Mon Dec 21 05:43:00 2026' };
  const ours = rig([child], [[701, 'run-1']]);
  expect(await ours.open.endLeft()).toEqual(['run-1']);
  expect(ours.killed).toEqual([-700]);
  const unmarked = rig([child]);
  expect(await unmarked.open.endLeft()).toEqual([]);
  const another = rig([child], [[701, 'run-2']]);
  expect(await another.open.endLeft()).toEqual([]);
  expect([...unmarked.killed, ...another.killed]).toEqual([]);
  // The id in another group: something the command moved out of its own on purpose.
  const moved = rig([{ ...child, pgid: 701 }], [[701, 'run-1']]);
  expect(await moved.open.endLeft()).toEqual([]);
});

test('a daemon that such a command started does not end itself', async () => {
  const self = { ...leader, pid: process.pid };
  const { open, killed } = rig([leader, self], [[process.pid, 'run-1']]);
  expect(await open.endLeft()).toEqual([]);
  expect(killed).toEqual([]);
});

test('no record, no look at the process table; one that ended is forgotten', async () => {
  const { open, samples } = rig([leader]);
  open.remove('run-1');
  expect(await open.endLeft()).toEqual([]);
  expect(samples()).toBe(0);
  const none = shellRecords.open(join(tmpdir(), 'flux-no-such-folder'));
  expect(await none.endLeft()).toEqual([]);
});

test('a record that is torn or names a group no command can have ends nothing', async () => {
  const { dataDir, open, killed, files } = rig([leader], [], []);
  mkdirSync(join(dataDir, 'shell-runs'));
  const bad = ['{"runId":"ru', '[]', '{"runId":"r","pid":700}'];
  for (const pid of [1, 0, -700, 1.5]) bad.push(JSON.stringify({ ...record, pid }));
  for (const [i, text] of bad.entries()) {
    writeFileSync(join(dataDir, 'shell-runs', `${i}.json`), text);
  }
  expect(await open.endLeft()).toEqual([]);
  expect(killed).toEqual([]);
  expect(files()).toEqual([]);
});

test('an entry that cannot be read does not keep the others', async () => {
  const { dataDir, open, killed, files } = rig([leader]);
  mkdirSync(join(dataDir, 'shell-runs', 'a-folder'));
  expect(await open.endLeft()).toEqual(['run-1']);
  expect(killed).toEqual([-700]);
  expect(files()).toEqual([]);
});

test('a process table that cannot be read keeps the records for the next start', async () => {
  const { dataDir, files } = rig([]);
  const broken = shellRecords.open(dataDir, { sample: () => Promise.reject(new Error('no ps')) });
  await expect(broken.endLeft()).rejects.toThrow('no ps');
  expect(files()).toEqual(['run-1.json']);
});

// The wall clock, since it is held against the start `ps` gives.
const now = (): number => performance.timeOrigin + performance.now();

const twoCommands = (): { left: ChildProcess; other: ChildProcess; from: number; to: number } => {
  const options = { detached: true, stdio: 'ignore' } as const;
  const from = now();
  // With its run's id, as the runner starts one: on Linux the start time alone is often a second off.
  const env = { ...process.env, [shellRecords.marker]: 'left' };
  const left = spawn('sh', ['-c', 'sleep 60 & wait'], { ...options, env });
  const to = now();
  return { left, other: spawn('sh', ['-c', 'sleep 60 & wait'], options), from, to };
};

// The real process table and the real signal: one group is the command's, one is not.
test('on this box, the command left running ends and its neighbour does not', async () => {
  const { left, other, from, to } = twoCommands();
  const ended = once(left, 'exit');
  const dataDir = mkdtempSync(join(tmpdir(), 'flux-shell-records-'));
  const open = shellRecords.open(dataDir);
  open.add({ runId: 'left', pid: Number(left.pid), from, to });
  // The other pid, noted by a daemon of an hour ago.
  open.add({ runId: 'other', pid: Number(other.pid), from: from - 3_600_000, to: to - 3_600_000 });
  try {
    expect(await open.endLeft()).toEqual(['left']);
    expect(await ended).toEqual([null, 'SIGKILL']);
    expect(process.kill(Number(other.pid), 0)).toBe(true);
  } finally {
    process.kill(-Number(other.pid), 'SIGKILL');
  }
});
