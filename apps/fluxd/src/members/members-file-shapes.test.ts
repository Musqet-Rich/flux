// @full-writes
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { openBox } from '../open-box.ts';
import { DamagedListError } from './damaged-list-error.ts';
import { membersFile } from './members-file.ts';
import { OldListError } from './old-list-error.ts';

// What the program could take for an empty list: whoever was removed would be served again.

let folder = '';
let path = '';
beforeEach(async () => {
  folder = await tempFolder();
  path = join(folder, 'members.db');
  (await openBox(folder)).close();
});

const change = (sql: string): Buffer => {
  const db = new DatabaseSync(path);
  db.exec(sql);
  db.close();
  return readFileSync(path);
};

test('one from before 3.0 is refused in plain words and left as it is', async () => {
  const before = change(`
    DROP TABLE claims;
    CREATE TABLE claims (by TEXT NOT NULL, of TEXT NOT NULL, PRIMARY KEY (by, of)) STRICT;
    PRAGMA user_version = 1;`);
  expect(() => membersFile(path)).toThrow(OldListError);
  await expect(openBox(folder)).rejects.toThrow(
    /^the member list .* is from a fluxd before 3\.0, or damaged.* Put it back from a backup\. Only if there is none, move/u,
  );
  expect(readFileSync(path).equals(before)).toBe(true);
});

test('one of a later 3.x that has a table more is read', async () => {
  change('CREATE TABLE more (x); PRAGMA user_version = 3;');
  const box = await openBox(folder);
  expect(box.members.standing(box.id)).toBe('served');
  box.close();
});

test.each([
  ['without its mark', 'PRAGMA application_id = 0'],
  ['without its claims', 'DROP TABLE claims'],
  ['without its records', 'DROP TABLE records'],
  ['with claims whose sum is wrong', "INSERT INTO claims VALUES ('a', 'b', 'c')"],
])('one %s is damaged', async (_, sql) => {
  change(sql);
  await expect(openBox(folder)).rejects.toThrow(DamagedListError);
});

test.each([
  ['emptied', ''],
  ['with nothing in it', 'VACUUM'],
])('one that was %s is no first start', async (_, sql) => {
  writeFileSync(path, '');
  const other = `${path}.other`;
  const db = new DatabaseSync(other);
  db.exec(sql);
  db.close();
  copyFileSync(other, path);
  await expect(openBox(folder)).rejects.toThrow('has no member list any more');
});
