// @full-writes
import fs, {
  chmodSync,
  mkdirSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { person } from '../test/people.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { openBox } from './open-box.ts';
import { openDataFolder } from './open-data-folder.ts';
import { StartError } from './start-error.ts';

// What is in a folder decides whether it is this box's, and what is said about it.

let folder = '';
beforeEach(async () => {
  folder = join(await tempFolder(), 'box');
  mkdirSync(folder);
});

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
});

const warn = vi.fn<(sentence: string) => void>();
beforeEach(() => {
  warn.mockClear();
});

const open = (): string => openDataFolder({ FLUXD_DATA: folder }, join(folder, '../home'), warn);
const mode = (path: string): number => statSync(path).mode % 0o1000;
const put = (files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
};
const { id } = await person();
const ours = `{"id":"${id}","key":"x"}`;

test.each<[string, Record<string, string>]>([
  ['a letter', { 'letter.txt': 'x' }],
  ['a home with only hidden files', { '.ssh': 'x', '.zshrc': 'x' }],
  ['the key of another program', { key: 'of another program' }],
  ['such a key and a photo', { key: 'x', 'photo.jpg': 'x' }],
  ['the start of a key and no id', { key: '{"id":"short"' }],
  ['a key that has an id in another way', { key: `{'id':'${id}` }],
  ['the list of another program', { 'members.db': 'x' }],
  ['a new key of another program', { 'key.new': 'x' }],
  ['a cut-off start and a letter', { 'fluxd.lock': '', 'letter.txt': 'x' }],
  ['a name that every object has', { constructor: '' }],
  ['a format of another program', { 'data-format': 'csv' }],
  ['a file called like the worktrees', { worktrees: 'x' }],
])('%s is somebody else, and is left as it was', (_, files) => {
  put(files);
  chmodSync(folder, 0o755);
  for (const name of Object.keys(files)) chmodSync(join(folder, name), 0o644);
  expect(open).toThrow('has other files in it');
  expect(open).toThrow(StartError);
  expect(readdirSync(folder).toSorted()).toEqual(Object.keys(files).toSorted());
  expect(mode(folder)).toBe(0o755);
  for (const name of Object.keys(files)) expect(mode(join(folder, name))).toBe(0o644);
  expect(warn).not.toHaveBeenCalled();
});

test.each<[string, Record<string, string>]>([
  ['what a system leaves', { '.DS_Store': 'x', '.localized': '' }],
  ['our key, whatever is beside it', { key: ours, 'log.db': 'x', 'letter.txt': 'x' }],
  ['a start cut off at the lock', { 'fluxd.lock': '', 'fluxd.lock-journal': 'x' }],
  ['a start cut off in the key', { 'fluxd.lock': '', 'members.db': '', 'key.new': '{"i' }],
  ['a start cut off before the key', { 'members.db': '', 'key.new': '' }],
  ['a start cut off in the list', { 'members.db': '', 'members.db-journal': 'x', 'key.new': ours }],
  ['a start cut off in the format', { 'fluxd.lock': '', 'data-format.new': '' }],
  ['a start cut off after the format', { 'fluxd.lock': '', 'data-format': '1\n' }],
  ['a move cut off before it began', { 'fluxd.lock': '', 'moving.new': '{"o' }],
])('%s is taken', (_, files) => {
  put(files);
  expect(open()).toContain('box');
});

test('what stays when a box is set aside is a place to begin, and nothing else beside it', () => {
  for (const name of ['worktrees', 'files']) mkdirSync(join(folder, name));
  put({ 'files/letter.txt': 'x', 'worktrees/one': 'x' });
  expect(open()).toContain('box');
  put({ 'letter.txt': 'x' });
  expect(open).toThrow('has other files in it');
});

test('a link called like the worktrees is somebody else', () => {
  symlinkSync(join(folder, '..'), join(folder, 'worktrees'));
  expect(open).toThrow('has other files in it');
});

test("another program's SQLite file is not our list", () => {
  const other = new DatabaseSync(join(folder, 'members.db'));
  other.exec('CREATE TABLE members (name TEXT)');
  other.close();
  expect(open).toThrow('has other files in it');
  expect(readdirSync(folder)).toEqual(['members.db']);
});

test('a list without its key is known as ours, and only the start says what is missing', async () => {
  const box = await openBox(folder);
  box.close();
  fs.rmSync(join(folder, 'key'));
  put({ 'letter.txt': 'x' });
  await expect(openBox(open())).rejects.toThrow('has no key any more');
});

const close = (ofFolder: number, ofKey: number): void => {
  put({ key: ours });
  chmodSync(folder, ofFolder);
  chmodSync(join(folder, 'key'), ofKey);
  open();
  open();
  expect([mode(folder), mode(join(folder, 'key'))]).toEqual([0o700, 0o600]);
};

test.each([
  [0o755, 0o644],
  [0o710, 0o640],
  [0o701, 0o604],
  [0o710, 0o604],
])('says once that others could read the key (folder %o, key %o)', (ofFolder, ofKey) => {
  close(ofFolder, ofKey);
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.lastCall?.[0]).toContain('could be read by other users of this machine');
});

test.each([
  [0o755, 0o600],
  [0o700, 0o644],
  [0o744, 0o644],
  [0o755, 0o622],
])('closes both without a word if nobody could (folder %o, key %o)', (ofFolder, ofKey) => {
  close(ofFolder, ofKey);
  expect(warn).not.toHaveBeenCalled();
});

test('says nothing about an open folder without a key', () => {
  chmodSync(folder, 0o755);
  open();
  expect(mode(folder)).toBe(0o700);
  expect(warn).not.toHaveBeenCalled();
});

test('a disk that keeps no rights is refused', () => {
  chmodSync(folder, 0o755);
  vi.spyOn(fs, 'chmodSync').mockReturnValue();
  syncBuiltinESMExports();
  expect(open).toThrow('cannot be closed to other users');
  expect(open).toThrow(StartError);
});
