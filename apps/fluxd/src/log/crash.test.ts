// @full-writes
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

const session = logs.session('me');
const step = (at: number) => [
  { kind: 'msg.agent' as const, session, term: 1, body: { turn: 't', text: `${at}` } },
  { kind: 'notes' as const, session, term: 1, body: { text: `${at}` } },
  { kind: 'setting' as const, body: { name: 'compact-at', value: 100_000 + at } },
];

// A file is right if it holds whole steps only, and what is worked out fits the last of them.
const stepsIn = (store: LogStore, log: string): number => {
  const last = store.last(log);
  expect(last % 3).toBe(0);
  const steps = last / 3;
  const [notes] = store.values('notes');
  const [setting] = store.values('setting');
  expect(Number(notes?.body.text.split(' ')[0] ?? 0)).toBe(steps);
  expect(setting?.body.value ?? 100_000).toBe(100_000 + steps);
  return steps;
};

const integrity = (file: string): unknown => {
  const db = new DatabaseSync(file);
  const result = db.prepare('PRAGMA integrity_check').get()?.['integrity_check'];
  db.close();
  return result;
};

test('a write cut off at any point leaves a file with whole steps only', () => {
  const store = world.open();
  const file = join(world.folder, 'log.db');
  for (let at = 1; at <= 6; at += 1) store.append(step(at));
  // What a write adds goes to the end of this file first. Cut it everywhere.
  const whole = readFileSync(`${file}-wal`);
  const seen = new Set<number>();
  for (let cut = 0; cut <= whole.length; cut += Math.ceil(whole.length / 23)) {
    const folder = join(world.folder, `${cut}`);
    mkdirSync(folder);
    const copy = join(folder, 'log.db');
    copyFileSync(file, copy);
    writeFileSync(`${copy}-wal`, whole.subarray(0, cut));
    const after = world.open({ file: copy });
    seen.add(stepsIn(after, store.log));
    after.append(step(99));
    after.close();
    expect(integrity(copy)).toBe('ok');
  }
  // The test is worth something only if the cuts fell inside most of the steps.
  expect(seen.size).toBeGreaterThan(4);
}, 60_000);

test('a cut never leaves an entry of a limited member that is not counted, nor a count without it', () => {
  const store = world.open();
  const file = join(world.folder, 'log.db');
  for (let at = 1; at <= 6; at += 1) {
    const by = logs.writer('limited', `run${at}`);
    expect(store.take([by.text('later', {})], undefined, logs.limited)).toEqual(['taken']);
  }
  const whole = readFileSync(`${file}-wal`);
  const seen = new Set<unknown>();
  for (let cut = 0; cut <= whole.length; cut += Math.ceil(whole.length / 23)) {
    const folder = join(world.folder, `${cut}`);
    mkdirSync(folder);
    copyFileSync(file, join(folder, 'log.db'));
    writeFileSync(join(folder, 'log.db-wal'), whole.subarray(0, cut));
    world.open({ file: join(folder, 'log.db') }).close();
    const count = logs.table(folder, 'entries').length;
    // The table comes with the first count.
    const counted = logs
      .table(folder, 'sqlite_schema')
      .filter(({ name }) => name === 'intake')
      .flatMap(() => logs.table(folder, 'intake'));
    expect(counted.reduce((sum, row) => sum + Number(row['logs']), 0)).toBe(count);
    seen.add(count);
  }
  expect(seen.size).toBeGreaterThan(4);
}, 60_000);

const said = async (child: ChildProcess, enough: number): Promise<string> => {
  let latest = '';
  if (child.stdout === null) throw new TypeError('its output goes nowhere');
  for await (const line of createInterface({ input: child.stdout })) {
    latest = line;
    if (line.endsWith(` ${enough}`)) child.kill('SIGKILL');
  }
  return latest;
};

test.each([1, 2, 7, 30])(
  'what it said was stored is there: killed after %i',
  async (enough) => {
    const file = join(world.folder, 'log.db');
    const program = fileURLToPath(new URL('test/write-until-killed.ts', import.meta.url));
    const child = spawn(process.execPath, [program, file, logs.boxId('me')], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const closed = once(child, 'close');
    const [log = '', steps] = (await said(child, enough)).split(' ');
    await closed;
    expect(child.signalCode).toBe('SIGKILL');
    expect(Number(steps)).toBeGreaterThanOrEqual(enough);
    const store = world.open();
    expect(stepsIn(store, log)).toBeGreaterThanOrEqual(Number(steps));
    store.close();
    expect(integrity(file)).toBe('ok');
  },
  60_000,
);
