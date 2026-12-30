// @full-writes
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';

import type { Person } from '../test/people.ts';
import { added, person, removed } from '../test/people.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { whenLogIsFull } from '../test/when-log-is-full.ts';
import { faults } from './log/test/faults.ts';
import type { Box } from './open-box.ts';
import { openBox } from './open-box.ts';

const [a, c] = await Promise.all([person(), person()]);

let folder = '';
let box: Box;
beforeEach(async () => {
  folder = await tempFolder();
  box = await openBox(folder);
  return () => {
    box.close();
  };
});

// A setting counts from a full box only.
const setting = (by: Person, value: number, seq = 1): string =>
  JSON.stringify({
    log: `${by.id}.x`,
    seq,
    stamp: value,
    time: 1,
    kind: 'setting',
    body: { name: 'compact-at', value },
  });
const inForce = (): unknown[] => box.log.store.values('setting').map(({ body }) => body.value);

test('is open with the box, and there again after a restart', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  expect(box.log.store.take([setting(a, 100_001)])).toEqual(['taken']);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_001]);
});

test('what a box wrote counts once it is known as a full one, and not before', async () => {
  box.log.store.take([setting(a, 100_001), setting(c, 100_002)]);
  expect(inForce()).toEqual([]);
  await box.members.add({ key: c.key, type: 'limited' });
  expect(inForce()).toEqual([]);
  await box.members.add({ key: a.key, type: 'full' });
  expect(inForce()).toEqual([100_001]);
});

test('after a removal, at this box or by another, what it had given still counts', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  await box.members.add({ key: c.key, type: 'full' });
  box.log.store.take([setting(a, 100_001)]);
  await box.members.take([{ from: c.id, texts: [removed(a)] }]);
  expect(box.members.standing(a.id)).toBe('removed');
  expect(inForce()).toEqual([100_001]);
  // Also what another box brings of it later (1-log, 3.8).
  box.log.store.take([setting(a, 100_005, 2), setting(c, 100_003)]);
  expect(inForce()).toEqual([100_005]);
  box.members.remove(c.id);
  expect(inForce()).toEqual([100_005]);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_005]);
});

test('nobody can make it leave out what a full box wrote', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  await box.members.add({ key: c.key, type: 'full' });
  box.log.store.take([setting(a, 100_001)]);
  await box.members.take([{ from: c.id, texts: [added(a, c, { type: 'limited' })] }]);
  expect(inForce()).toEqual([100_001]);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_001]);
});

test('on a full disk the member is one all the same, and the log follows', async () => {
  box.log.store.take([setting(a, 100_001)]);
  await whenLogIsFull(async () => {
    await box.members.add({ key: a.key, type: 'full' });
    expect(box.members.standing(a.id)).toBe('served');
    // Worked out in memory.
    expect(inForce()).toEqual([100_001]);
    expect(() => box.log.store.take([setting(a, 100_002, 2)])).toThrow('disk is full');
  });
  expect(box.log.store.take([setting(a, 100_003, 2)])).toEqual(['taken']);
  expect(inForce()).toEqual([100_003]);
});

test('a log that fails takes nothing back of a change of the members, and says so', async () => {
  const warn = vi.fn<(sentence: string) => void>();
  box.close();
  box = await openBox(folder, () => 5, warn);
  vi.spyOn(StatementSync.prototype, 'get').mockImplementation(() => {
    throw Object.assign(new TypeError('disk I/O error'), { errcode: 10 });
  });
  await box.members.add({ key: a.key, type: 'full' });
  expect(box.log.store.membersChanged).toThrow('disk I/O error');
  vi.restoreAllMocks();
  expect(box.members.standing(a.id)).toBe('served');
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('disk I/O error'));
});

test('is closed with the box', () => {
  const { store } = box.log;
  box.close();
  expect(() => store.take([setting(a, 100_001)])).toThrow('not open');
});

test('a damaged log is put aside, and the operator hears it before and after', async () => {
  box.close();
  const file = join(folder, 'log.db');
  writeFileSync(file, 'no database '.repeat(500));
  const warn = vi.fn<(sentence: string) => void>();
  box = await openBox(folder, () => 5, warn);
  expect(warn.mock.calls.map(([sentence]) => sentence)).toEqual([
    expect.stringContaining(`the log ${file} is damaged`),
    `what was damaged of the log is kept: ${file}.damaged-1. Delete all of it once you miss nothing.`,
  ]);
  expect(existsSync(`${file}.damaged-1`)).toBe(true);
  // Again at the next start, as the one before may have been killed first, and all of them.
  box.close();
  writeFileSync(`${file}.damaged-7`, 'another');
  box = await openBox(folder, () => 5, warn);
  expect(warn).toHaveBeenCalledTimes(3);
  expect(warn).toHaveBeenLastCalledWith(
    expect.stringContaining(`${file}.damaged-1, ${file}.damaged-7.`),
  );
});

test('a disk that cannot be read stops the start in plain words, and nothing is put aside', async ({
  onTestFinished,
}) => {
  box.close();
  const end = faults.inStatement('quick_check', 266);
  onTestFinished(end);
  await expect(openBox(folder)).rejects.toMatchObject({
    name: 'StartError',
    message: expect.stringContaining('could not read or write the log') as string,
  });
  end();
  expect(readdirSync(folder).filter((name) => name.includes('damaged'))).toEqual([]);
  box = await openBox(folder);
});

test('if what was saved of a damaged log is damaged too, the start stops in plain words', async ({
  onTestFinished,
}) => {
  box.close();
  // Nothing has been worked out from this one yet.
  writeFileSync(join(folder, 'log.db'), 'no database '.repeat(500));
  const end = faults.inStatement('FROM entries ORDER BY', 11);
  onTestFinished(end);
  await expect(openBox(folder)).rejects.toMatchObject({
    name: 'StartError',
    message: expect.stringContaining('is damaged too. Nothing was deleted.') as string,
  });
  end();
  expect(readdirSync(folder).filter((name) => name.includes('damaged'))).toEqual([]);
  box = await openBox(folder);
});

test('a log that cannot be opened is named, with the number of SQLite', async () => {
  box.close();
  const file = join(folder, 'log.db');
  mkdirSync(`${file}-wal`);
  await expect(openBox(folder)).rejects.toMatchObject({
    name: 'StartError',
    message: `the log ${file} cannot be used: SQLite error 14`,
  });
});

test('without room for what the log has to work out, it starts, and the log follows later', async () => {
  box.log.store.take([setting(a, 100_001)]);
  await whenLogIsFull(async () => {
    await box.members.add({ key: a.key, type: 'full' });
    box.close();
    box = await openBox(folder);
    expect(inForce()).toEqual([100_001]);
    expect(() => box.log.store.take([setting(a, 100_002, 2)])).toThrow('disk is full');
  });
  expect(box.log.store.take([setting(a, 100_002, 2)])).toEqual(['taken']);
  expect(inForce()).toEqual([100_002]);
});

test('a log that is something else stops the start with a plain message', async () => {
  box.close();
  rmSync(join(folder, 'log.db'));
  const other = new DatabaseSync(join(folder, 'log.db'));
  other.exec('CREATE TABLE theirs (x)');
  other.close();
  await expect(openBox(folder)).rejects.toMatchObject({
    name: 'StartError',
    message: expect.stringContaining('is not a log of Flux 3') as string,
  });
  // Nor does the folder stay locked.
  await expect(openBox(folder)).rejects.not.toThrow('another fluxd');
});
