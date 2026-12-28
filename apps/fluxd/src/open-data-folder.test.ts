import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { openDataFolder } from './open-data-folder.ts';
import { StartError } from './start-error.ts';
import { V2FolderError } from './v2-folder-error.ts';

let home = '';
beforeEach(async () => {
  home = realpathSync.native(await tempFolder());
});

afterEach(() => {
  vi.restoreAllMocks();
});

const open = (folder: string, more: NodeJS.ProcessEnv = {}): string =>
  openDataFolder({ FLUXD_DATA: folder, ...more }, home);
const mode = (path: string): number => statSync(path).mode % 0o1000;

test('makes the folder and those above it, for the operator only', () => {
  expect(openDataFolder({}, home)).toBe(join(home, '.fluxd'));
  expect(mode(join(home, '.fluxd'))).toBe(0o700);
  expect(open(join(home, 'a/b/c'))).toBe(join(home, 'a/b/c'));
  expect(['a', 'a/b', 'a/b/c'].map((path) => mode(join(home, path)))).toEqual([
    0o700, 0o700, 0o700,
  ]);
});

test('gives the real path behind a link', () => {
  mkdirSync(join(home, 'disk'));
  symlinkSync(join(home, 'disk'), join(home, 'link'));
  expect(open(join(home, 'link'))).toBe(join(home, 'disk'));
  expect(open(join(home, 'link/new/box'))).toBe(join(home, 'disk/new/box'));
});

test('closes a folder that others could look into', () => {
  const folder = join(home, 'open');
  mkdirSync(folder);
  chmodSync(folder, 0o755);
  open(folder);
  expect(mode(folder)).toBe(0o700);
});

test.each(['v2', 'v2/inner', 'v2/not/there/yet', 'inner', 'inner/new'])(
  "refuses V2's folder through a link, as %s, and leaves it alone",
  (path) => {
    mkdirSync(join(home, '.flux/inner'), { recursive: true });
    chmodSync(join(home, '.flux'), 0o755);
    symlinkSync(join(home, '.flux'), join(home, 'v2'));
    symlinkSync(join(home, '.flux/inner'), join(home, 'inner'));
    expect(() => open(join(home, path))).toThrow(V2FolderError);
    expect(readdirSync(join(home, '.flux'))).toEqual(['inner']);
    expect(readdirSync(join(home, '.flux/inner'))).toEqual([]);
    expect(mode(join(home, '.flux'))).toBe(0o755);
  },
);

test("refuses a V2 folder that is itself a link, and one where V2's own setting says", () => {
  mkdirSync(join(home, 'big-disk'));
  symlinkSync(join(home, 'big-disk'), join(home, '.flux'));
  expect(() => open(join(home, 'big-disk/x'))).toThrow(V2FolderError);
  mkdirSync(join(home, 'elsewhere'));
  const v2 = { FLUX_DATA_DIR: join(home, 'elsewhere') };
  expect(() => open(join(home, 'elsewhere'), v2)).toThrow(V2FolderError);
  expect(open(join(home, 'elsewhere'))).toBe(join(home, 'elsewhere'));
  // Empty is not the current directory.
  vi.spyOn(process, 'cwd').mockReturnValue(home);
  expect(open(join(home, 'mine'), { FLUX_DATA_DIR: '' })).toBe(join(home, 'mine'));
});

test('a folder with other things in it is not taken, and not changed', () => {
  writeFileSync(join(home, 'letter.txt'), 'x');
  chmodSync(home, 0o755);
  expect(() => open(home)).toThrow('has other files in it');
  expect(() => open(home)).toThrow(StartError);
  expect(mode(home)).toBe(0o755);
});

test.each(['key', 'key.new', 'members.db', '.DS_Store', 'fluxd.lock'])(
  'one with %s in it is taken',
  (name) => {
    const folder = join(home, 'box');
    mkdirSync(folder);
    writeFileSync(join(folder, name), 'x');
    expect(open(folder)).toBe(folder);
  },
);

test('a file is not a folder, and a link to nowhere is none', () => {
  writeFileSync(join(home, 'file'), 'x');
  symlinkSync(join(home, 'gone'), join(home, 'dangling'));
  expect(() => open(join(home, 'file'))).toThrow(StartError);
  expect(() => open(join(home, 'file/x'))).toThrow(StartError);
  expect(() => open(join(home, 'dangling'))).toThrow(StartError);
  expect(existsSync(join(home, 'gone'))).toBe(false);
});

test('two names of one file are not V2', () => {
  // Only to be sure that numbers of files are compared together with their disk and not by chance.
  mkdirSync(join(home, '.flux'));
  writeFileSync(join(home, '.flux/x'), '');
  mkdirSync(join(home, 'box'));
  linkSync(join(home, '.flux/x'), join(home, 'box/key'));
  expect(open(join(home, 'box'))).toBe(join(home, 'box'));
});
