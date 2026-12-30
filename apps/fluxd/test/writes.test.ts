import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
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

afterEach(writes.quick);

// 2 is FULL, 3 is EXTRA: that a commit is one before the next begins is not touched.
test('a test does not wait until the drive has emptied its cache', async () => {
  const folder = await tempFolder();
  expect(said(logFile(join(folder, 'log.db')).db)).toEqual([2, 0, 0]);
  expect(said(membersFile(join(folder, 'members.db')).db)).toEqual([3, 0, 0]);
});

test('with full writes it does, as fluxd itself', async () => {
  writes.full();
  const folder = await tempFolder();
  expect(said(logFile(join(folder, 'log.db')).db)).toEqual([2, 1, 1]);
  expect(said(membersFile(join(folder, 'members.db')).db)).toEqual([3, 1, 0]);
});

test('a test file asks for them with one line, and a slip in it does not pass', () => {
  expect(writes.isFull("// @full-writes\nimport 'it';\n")).toBe(true);
  expect(writes.isFull("import 'it';\n// Writes a file.\n")).toBe(false);
  expect(() => writes.isFull('// @full writes\n')).toThrow('is not "// @full-writes"');
});
