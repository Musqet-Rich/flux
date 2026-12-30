// @full-writes
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { StartError } from '../start-error.ts';
import { DamagedListError } from './damaged-list-error.ts';
import type { MembersFile } from './members-file.ts';
import { membersFile } from './members-file.ts';
import { NotStoredError } from './not-stored-error.ts';

let path = '';
beforeEach(async () => {
  path = join(await tempFolder(), 'members.db');
});

const begun = (): MembersFile => {
  const file = membersFile(path);
  file.begin('box', { text: 'first', heard: 1 });
  return file;
};
const again = (): ReturnType<MembersFile['read']> => {
  const file = membersFile(path);
  const stored = file.read();
  file.close();
  return stored;
};

test('is empty until it is begun, and then keeps texts and claims as they came', () => {
  const file = membersFile(path);
  expect(file.read()).toEqual({ box: undefined, records: [], claims: [] });
  file.begin('box', { text: 'first', heard: 1 });
  const text = '{ "kind":"later" , "x":"\\ud800 é 🙂" }';
  file.write({ records: [{ text, heard: 5 }], claims: [{ by: 'a', of: 'b' }], settled: [] });
  file.close();
  expect(again()).toEqual({
    box: 'box',
    records: [
      { text: 'first', heard: 1 },
      { text, heard: 5 },
    ],
    claims: [{ by: 'a', of: 'b' }],
  });
});

test('a text that is there keeps its time, and a settled claim is gone', () => {
  const file = begun();
  const claims = [
    { by: 'a', of: 'b' },
    { by: 'c', of: 'b' },
  ];
  file.write({ records: [], claims, settled: [] });
  file.write({ records: [{ text: 'first', heard: 9 }], claims, settled: ['a'] });
  file.close();
  const stored = again();
  expect(stored.records).toEqual([{ text: 'first', heard: 1 }]);
  expect(stored.claims).toEqual([{ by: 'c', of: 'b' }]);
});

test('a commit waits until the drive has it, on a Mac too', () => {
  const { db, close } = begun();
  // 3 is EXTRA.
  expect(db.prepare('PRAGMA synchronous').get()).toEqual({ synchronous: 3 });
  expect(db.prepare('PRAGMA fullfsync').get()).toEqual({ fullfsync: 1 });
  close();
});

test('its side file is for the operator only', () => {
  const { db, close } = begun();
  db.exec("BEGIN; INSERT INTO records VALUES ('x', 1)");
  expect(statSync(`${path}-journal`).mode % 0o1000).toBe(0o600);
  close();
});

test('a full disk says so, leaves nothing of the change, and later it goes on', () => {
  const file = begun();
  file.db.exec('PRAGMA max_page_count = 1');
  const big = { text: 'x'.repeat(50_000), heard: 1 };
  const change = { records: [{ text: 'small', heard: 1 }, big], claims: [], settled: [] };
  expect(() => {
    file.write(change);
  }).toThrow(NotStoredError);
  expect(() => {
    file.write(change);
  }).toThrow('the disk is full');
  expect(file.read().records).toHaveLength(1);
  file.db.exec('PRAGMA max_page_count = 1000');
  file.write(change);
  expect(file.read().records).toHaveLength(3);
  file.close();
});

test('a change that fails half way leaves nothing, and the next one works', () => {
  const file = begun();
  const good = { text: 'good', heard: 1 };
  expect(() => {
    file.write({ records: [good, { text: 'bad', heard: 1.5 }], claims: [], settled: [] });
  }).toThrow(NotStoredError);
  expect(file.read().records).toHaveLength(1);
  file.write({ records: [good], claims: [], settled: [] });
  expect(file.read().records).toHaveLength(2);
  file.close();
});

test.each(['first', 'claimant', 'accused'])('a wrong bit in %j stops the start', (word) => {
  const file = begun();
  file.write({ records: [], claims: [{ by: 'claimant', of: 'accused' }], settled: [] });
  file.close();
  const bytes = readFileSync(path);
  const at = bytes.indexOf(word);
  bytes.writeUInt8(bytes.readUInt8(at) ^ 1, at);
  writeFileSync(path, bytes);
  expect(() => membersFile(path)).toThrow(DamagedListError);
});

test.each(['no database at all, but long enough to be looked at as one '.repeat(20), 'short'])(
  'a file with something else in it stops the start',
  (content) => {
    writeFileSync(path, content);
    expect(() => membersFile(path)).toThrow(DamagedListError);
    expect(readFileSync(path, 'utf8')).toBe(content);
  },
);

test('a database of something else does too', () => {
  const other = new DatabaseSync(path);
  other.exec('CREATE TABLE theirs (x)');
  other.close();
  expect(() => membersFile(path)).toThrow(DamagedListError);
});

test('one that another program has locked is not damaged', () => {
  begun().close();
  const other = new DatabaseSync(path);
  other.exec('BEGIN EXCLUSIVE');
  let error: unknown;
  try {
    membersFile(path);
  } catch (thrown) {
    error = thrown;
  }
  expect(String(error)).toContain('cannot be used');
  expect(error).toBeInstanceOf(StartError);
  expect(error).not.toBeInstanceOf(DamagedListError);
  other.close();
});

test('a claim that came in two steps is there once', () => {
  const file = begun();
  const [one, other] = [
    { by: 'a', of: 'b' },
    { by: 'a', of: 'c' },
  ];
  file.write({ records: [], claims: [one], settled: [] });
  file.write({ records: [], claims: [other, one], settled: [] });
  expect(file.read().claims).toEqual([one, other]);
  file.close();
});
