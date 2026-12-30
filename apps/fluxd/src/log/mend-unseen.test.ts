// @full-writes
import { closeSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { DamagedFileError } from './damaged-file-error.ts';
import { faults } from './test/faults.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Damage that the check of the file does not see (1-log, 3.5). It is met when the entries are worked
// out again, as after an update of fluxd.

const update = { version: '3.0.1' };
let world: ReturnType<typeof logs.world>;
let path = '';
let texts: string[];
let by = '';
beforeEach(() => {
  world = logs.world();
  path = join(world.folder, 'log.db');
  const writer = logs.writer('a');
  by = writer.log;
  texts = Array.from({ length: 20 }, (_, at) => writer.text('later', { at }));
  const store = world.open();
  logs.give(store, ...texts);
  store.close();
  return () => {
    world.close();
  };
});

const checked = (): unknown => {
  const db = new DatabaseSync(path, { readOnly: true });
  const said = db.prepare('PRAGMA quick_check').get()?.['quick_check'];
  db.close();
  return said;
};
const aside = (): string[] => readdirSync(world.folder).filter((name) => /damaged-\d$/u.test(name));

test('an index that is damaged is mended, and no entry is lost', () => {
  const db = new DatabaseSync(path, { readOnly: true });
  const row = db
    .prepare("SELECT rootpage AS page FROM sqlite_schema WHERE name = 'sqlite_autoindex_entries_1'")
    .get();
  db.close();
  const start = (Number(row?.['page']) - 1) * 4096;
  // What stands first in it: its size, that of its head, and then the length of the name of the log.
  const cell = start + readFileSync(path).readUInt16BE(start + 8);
  const file = openSync(path, 'r+');
  writeSync(file, Buffer.from([0x86, 0xda, 0x8f, 0x0d]), 0, 4, cell + 2);
  closeSync(file);
  expect(checked()).toBe('ok');

  const store = world.open(update);
  expect(aside()).toEqual(['log.db.damaged-1']);
  expect(store.after(by, 0)).toEqual(texts);
  store.close();
  // Once is enough.
  world.open(update);
  expect(aside()).toHaveLength(1);
});

test.each([
  ['an entry', 'UPDATE entries SET seq = 9007199254740993 WHERE seq = 5', update, 1],
  ['an entry, by the same fluxd', 'UPDATE entries SET seq = 9007199254740993 WHERE seq = 5', {}, 1],
  ['a clock', `INSERT INTO clocks VALUES ('a', 9007199254740993)`, update, 0],
  ['what is worked out', 'UPDATE d_writers SET is_full = 9007199254740993', {}, 0],
])('a number too large for Node in %s is mended', (_name, sql, options, damaged) => {
  logs.edit(world.folder, sql);
  expect(checked()).toBe('ok');
  const store = world.open(options);
  expect(aside()).toHaveLength(1);
  expect(store.last(by)).toBe(texts.length);
  expect(store.odd().damaged).toBe(damaged);
});

// Nor does every start put one more aside.
test('if the new file fails in the same way, it stops, and the log stays where it is', () => {
  const before = readFileSync(path);
  const end = faults.inStatement('FROM entries ORDER BY', 11);
  onTestFinished(end);
  expect(() => world.open(update)).toThrow(DamagedFileError);
  expect(readFileSync(path).equals(before)).toBe(true);
  expect(readdirSync(world.folder).filter((name) => /new|damaged/u.test(name))).toEqual([]);
  end();
  expect(world.open(update).after(by, 0)).toEqual(texts);
});

test('if working them out fails with what may pass, all stays as it was, and nothing is left open', () => {
  const end = faults.inStatement('FROM entries ORDER BY', 5);
  onTestFinished(end);
  expect(() => world.open(update)).toThrow('it fails');
  // SQLite takes its side files away when the last connection is closed.
  expect(readdirSync(world.folder)).toEqual(['log.db']);
});

test('the new file is said to be damaged also if that is met where nothing is worked out', () => {
  const end = faults.inStatement('SELECT ahead FROM clocks', 11);
  onTestFinished(end);
  expect(() => world.open()).toThrow(DamagedFileError);
  expect(aside()).toEqual([]);
});
