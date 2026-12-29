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

test.each([
  ['the list of tables', () => faults.inStatement('SELECT (SELECT', 266)],
  ['the entries', () => faults.inRows(266)],
])('if the disk cannot be read for a while, the damaged one stays (%s)', (_name, begin) => {
  const end = begin();
  onTestFinished(end);
  expect(() => world.open()).toThrow('it fails');
  end();
  expect(names().filter((name) => /new|damaged/u.test(name))).toEqual([]);
  isOpenedWhole();
});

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
