import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { servicePath } from './service-path.ts';

let around = '';
let home = '';
beforeEach(async () => {
  around = realpathSync.native(await tempFolder());
  home = join(around, 'home');
});

const folder = (...parts: readonly string[]): string => {
  const path = join(around, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
};
const whyLeft = (path: string): string | undefined =>
  servicePath(`/usr/bin:${path}:/bin`, home).left.find((one) => one.folder === path)?.why;

test('keeps the order, and names each folder once, also one that is not there yet', () => {
  expect(servicePath('/usr/bin:/not/there:/bin:/usr/bin', home)).toEqual({
    path: '/usr/bin:/not/there:/bin',
    left: [],
  });
});

test.each(['', '.', 'bin', './node_modules/.bin', '~/bin'])('leaves out %j', (part) => {
  expect(servicePath(`/usr/bin:${part}:/bin`, home).path).toBe('/usr/bin:/bin');
  expect(whyLeft(part)).toBe('it depends on the folder one is in');
});

test('leaves out what is gone after a logout, as what fnm has for each terminal window', () => {
  const fnm = '/run/user/501/fnm_multishells/77_1/bin';
  expect(servicePath(`${fnm}:/usr/bin:/run/users/bin`, home)).toEqual({
    path: '/usr/bin:/run/users/bin',
    left: [{ folder: fnm, why: 'it goes when you log out' }],
  });
});

test('leaves out what is in a project, by whatever way it leads there', () => {
  folder('home/code/app/.git');
  const bin = folder('home/code/app/tools/bin');
  expect(whyLeft(bin)).toBe('it is in a repo');
  expect(whyLeft(join(bin, 'not-there'))).toBe('it is in a repo');
  symlinkSync(bin, join(home, 'bin'));
  expect(whyLeft(join(home, 'bin'))).toBe('it is in a repo');
  expect(whyLeft(folder('home/code/plain/node_modules/.bin'))).toBe('it belongs to a project');
  // A worktree has a file in the place of the folder.
  const worktree = folder('home/.fluxd/worktrees/one');
  writeFileSync(join(worktree, '.git'), 'gitdir: /elsewhere\n');
  expect(whyLeft(folder('home/.fluxd/worktrees/one/bin'))).toBe('it is in a repo');
  folder('work/app/.git');
  expect(whyLeft(folder('work/app/bin'))).toBe('it is in a repo');
});

test('keeps the tools that are repos themselves, and a home folder that is one', () => {
  folder('home/.nvm/.git');
  const nvm = folder('home/.nvm/versions/node/v24.11.0/bin');
  expect(whyLeft(nvm)).toBeUndefined();
  folder('home/.git');
  expect(whyLeft(folder('home/.local/bin'))).toBeUndefined();
  expect(whyLeft(nvm)).toBeUndefined();
  folder('.git');
  expect(whyLeft(folder('home/bin'))).toBeUndefined();
});
