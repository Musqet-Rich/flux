import { closeSync, fsyncSync, openSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test } from 'vitest';

import { logFile } from '../src/log/log-file.ts';
import { membersFile } from '../src/members/members-file.ts';
import { tempFolder } from './temp-folder.ts';
import { writes } from './writes.ts';

const said = (db: DatabaseSync): unknown[] => {
  const all = ['synchronous', 'fullfsync', 'checkpoint_fullfsync'].map(
    (name) => db.prepare(`PRAGMA ${name}`).get()?.[name],
  );
  db.close();
  return all;
};

// Of a file that is closed: whether anybody waits for the drive. If so, it is refused.
const isFlushed = async (folder: string): Promise<boolean[]> => {
  const handle = await open(join(folder, 'other'), 'w');
  await handle.close();
  const [{ status }] = await Promise.allSettled([handle.sync()]);
  const one = status === 'rejected';
  const file = openSync(join(folder, 'one'), 'w');
  closeSync(file);
  try {
    fsyncSync(file);
    return [false, one];
  } catch {
    return [true, one];
  }
};

afterEach(writes.quick);

// 0 is OFF, 2 is FULL, 3 is EXTRA.
test('a test does not wait for the drive', async () => {
  const folder = await tempFolder();
  expect(said(logFile(join(folder, 'log.db')).db)).toEqual([0, 0, 0]);
  expect(said(membersFile(join(folder, 'members.db')).db)).toEqual([0, 0, 0]);
  expect(await isFlushed(folder)).toEqual([false, false]);
});

test('with full writes it does, as fluxd itself', async () => {
  writes.full();
  const folder = await tempFolder();
  expect(said(logFile(join(folder, 'log.db')).db)).toEqual([2, 1, 1]);
  expect(said(membersFile(join(folder, 'members.db')).db)).toEqual([3, 1, 0]);
  expect(await isFlushed(folder)).toEqual([true, true]);
});

// Whoever is killed in a commit leaves all of it or nothing, also without the drive.
test('a commit is still one', async () => {
  const path = join(await tempFolder(), 'log.db');
  const { db } = logFile(path);
  db.exec('CREATE TABLE it (a); BEGIN; INSERT INTO it VALUES (1); INSERT INTO it VALUES (2)');
  const other = new DatabaseSync(path);
  const count = (): unknown => other.prepare('SELECT count(*) AS n FROM it').get()?.['n'];
  expect(count()).toBe(0);
  db.exec('COMMIT');
  expect(count()).toBe(2);
  other.close();
  db.close();
});

test('a test file asks for them with its first line', () => {
  expect(writes.isFull("// @full-writes\nimport 'it';\n")).toBe(true);
  expect(writes.isFull("import 'it';\n// Writes a file.\n")).toBe(false);
  expect(writes.isFull('// @vitest-environment node\n// @ts-expect-error: odd\n')).toBe(false);
});

test.each([
  '// @full writes',
  '//@full-writes',
  '// full-writes',
  '// @full-write',
  '// @Full-Writes',
  '// @full-wirtes',
  '/* @full-writes */',
  '// @full-writes ',
  "import 'it';\n// @full-writes",
])('%j stops the file', (text) => {
  expect(() => writes.isFull(`${text}\n`)).toThrow('is not "// @full-writes" in the first line');
});
