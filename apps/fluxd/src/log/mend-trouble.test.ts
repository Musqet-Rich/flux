// @full-writes
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import { faults } from './test/faults.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Mending a damaged log (1-log, 3.5) while more goes wrong: whatever happens, the damaged file stays
// or the new one has all that could be read.

let world: ReturnType<typeof logs.world>;
let path = '';
let texts: string[];
const by = logs.writer('a').log;
beforeEach(() => {
  world = logs.world();
  path = join(world.folder, 'log.db');
  const writer = logs.writer('a');
  texts = Array.from({ length: 20 }, (_, at) => writer.text('later', { at }));
  const store = world.open();
  logs.give(store, ...texts);
  store.close();
  // Only what is worked out is damaged, so that all the rest can be read.
  const db = new DatabaseSync(path, { readOnly: true });
  const root = db.prepare("SELECT rootpage AS at FROM sqlite_schema WHERE name = 'd_facts'").get();
  db.close();
  const file = openSync(path, 'r+');
  writeSync(file, Buffer.alloc(4096, 0x5a), 0, 4096, (Number(root?.['at']) - 1) * 4096);
  closeSync(file);
  return () => {
    world.close();
  };
});

const names = (): string[] => readdirSync(world.folder);
const isOpenedWhole = (): void => {
  expect(world.open().after(by, 0)).toEqual(texts);
  expect(names().filter((name) => /^log\.db\.damaged-\d$/u.test(name))).toHaveLength(1);
};
test('without room to move what was saved into the new file, the damaged one stays', () => {
  // The first is for a new log with nothing in it yet.
  const end = faults.inStatement('wal_checkpoint', 13, 2);
  onTestFinished(end);
  const before = readFileSync(path);
  expect(() => world.open()).toThrow(DiskFullError);
  end();
  expect(readFileSync(path).equals(before)).toBe(true);
  // Nor does what was made so far take up room.
  expect(names().filter((name) => /new|damaged/u.test(name))).toEqual([]);
  isOpenedWhole();
});

// SQLITE_IOERR_READ, SQLITE_CANTOPEN, SQLITE_BUSY and SQLITE_NOMEM: each may pass.
const mayPass = [266, 14, 5, 7];
test.each([
  ...mayPass.map((code) => [code, 'the list', () => faults.inStatement('SELECT (SELECT', code)]),
  ...mayPass.map((code) => [code, 'the entries', () => faults.inRows(code)]),
] as [number, string, () => () => void][])(
  'after error %i in %s, the damaged one stays',
  (...given) => {
    const end = given[2]();
    onTestFinished(end);
    expect(() => world.open()).toThrow('it fails');
    end();
    expect(names().filter((name) => /new|damaged/u.test(name))).toEqual([]);
    isOpenedWhole();
  },
);

test.each([1, 2, 3, 4])('stopped before change of name %i, it goes on from there', (last) => {
  for (const side of ['-wal', '-shm']) writeFileSync(path + side, '');
  const end = faults.inRename(last);
  onTestFinished(end);
  expect(() => world.open()).toThrow('killed');
  end();
  // SQLite would read the side files of the old one into the new one.
  expect([existsSync(path), existsSync(`${path}-wal`)]).not.toEqual([false, true]);
  isOpenedWhole();
});

// Flux never wrote such a number, and Node does not read one.
test('a number that the disk has made too large for Node does not stop the start', () => {
  const large = '9007199254740993';
  logs.edit(
    world.folder,
    `UPDATE entries SET seq = ${large} WHERE seq = 5;
     INSERT INTO lost VALUES ('${by}', ${large}); INSERT INTO clocks VALUES ('${by}', ${large})`,
  );
  const store = world.open();
  expect(store.damaged()).toEqual([{ log: by, seq: 5 }]);
  expect(store.last(by)).toBe(texts.length);
  expect(store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
});

test('a table that is not there is damage too, and does not stop the start', () => {
  logs.edit(world.folder, 'DROP TABLE lost');
  expect(world.open().putAside).toContain(`${path}.damaged-1`);
});

// SQLite's own numbers of the rows, by which they are asked for.
test('a row number that the disk has made large does not make the start take for ever', () => {
  const [one, two] = [logs.boxId('one'), logs.boxId('two')];
  logs.edit(
    world.folder,
    `INSERT INTO lost VALUES ('${by}', 7), ('${by}', 9);
     INSERT INTO clocks VALUES ('${one}', 5000), ('${two}', 6000);
     UPDATE lost SET rowid = ${2 ** 40} WHERE seq = 9;
     UPDATE clocks SET rowid = ${2 ** 40} WHERE box = '${two}'`,
  );
  expect(world.open().odd().lost).toBe(1);
  expect(logs.table(world.folder, 'clocks')).toEqual([{ box: one, ahead: 5000 }]);
  isOpenedWhole();
});

test('without the pages of clocks and lost places, the log is there all the same', () => {
  const db = new DatabaseSync(path, { readOnly: true });
  const pages = db.prepare(
    "SELECT rootpage AS at FROM sqlite_schema WHERE name IN ('clocks', 'lost')",
  );
  const roots = pages.all().map((row) => Number(row['at']));
  db.close();
  expect(roots).toHaveLength(2);
  const file = openSync(path, 'r+');
  for (const root of roots) writeSync(file, Buffer.alloc(4096, 0x5a), 0, 4096, (root - 1) * 4096);
  closeSync(file);
  isOpenedWhole();
});

test('a number that only a side file has is not used again', () => {
  writeFileSync(`${path}.damaged-1-wal`, 'earlier');
  expect(world.open().putAside).toContain(`${path}.damaged-2`);
  expect(readFileSync(`${path}.damaged-1-wal`, 'utf8')).toBe('earlier');
});
