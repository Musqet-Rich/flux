import { statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import type { Change, MembersFile } from './members-file.ts';
import { membersFile } from './members-file.ts';

// 160,000 claims: 400 members that each accuse all. What takes long is not the text but the number
// of pages of the file that change, as SQLite writes each on its own.

const ids = Array.from({ length: 400 }, (_, at) => `${at}`.padStart(22, '0'));
const claims = ids.flatMap((by) => ids.map((of) => ({ by, of })));

let path = '';
let file: MembersFile;
beforeEach(async () => {
  path = join(await tempFolder(), 'members.db');
  file = membersFile(path);
  file.begin('box', { text: 'first', heard: 1 });
  return () => {
    file.close();
  };
});

// How many pages a change adds to the file, and how many of those that were there it changes: these
// are in the side file until the end.
const pagesOf = (change: Partial<Change>): number => {
  const before = statSync(path).size;
  let old = 0;
  const real = DatabaseSync.prototype.exec.bind(file.db);
  const exec = vi.spyOn(file.db, 'exec').mockImplementation((sql) => {
    if (sql === 'COMMIT') old = statSync(`${path}-journal`).size;
    real(sql);
  });
  file.write({ records: [], claims: [], settled: [], ...change });
  exec.mockRestore();
  expect(old).toBeGreaterThan(0);
  return Math.ceil((statSync(path).size - before + old) / 4096);
};

test('storing and settling a flood of claims changes few pages', () => {
  // With a row for each claim it would be some 4,000.
  expect(pagesOf({ claims })).toBeLessThan(1500);
  expect(file.read().claims).toEqual(claims);
  expect(pagesOf({ settled: ids })).toBeLessThan(1500);
  expect(file.read().claims).toEqual([]);
});

test('what is stored already takes no page', () => {
  file.write({ records: [], claims, settled: [] });
  const size = statSync(path).size;
  file.write({ records: [], claims, settled: [] });
  expect(statSync(path).size).toBe(size);
});
