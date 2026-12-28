import { execFileSync } from 'node:child_process';
import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { repoRoots } from './repo-roots.ts';

// Not the settings of whoever runs the tests.
const env = { PATH: process.env['PATH'] ?? '', GIT_CONFIG_GLOBAL: '/dev/null', HOME: '/nowhere' };
const git = (folder: string, ...args: readonly string[]): void => {
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
  execFileSync('git', [...who, ...args], { cwd: folder, env, stdio: 'pipe' });
};

// A made-up place with a repo in `main` that has one commit.
const withRepo = async (): Promise<string> => {
  const place = await realpath(await tempFolder());
  await mkdir(join(place, 'main', 'sub', 'deep'), { recursive: true });
  git(join(place, 'main'), 'init', '-q');
  git(join(place, 'main'), 'commit', '-q', '--allow-empty', '-m', 'first');
  return place;
};

test('in a subfolder it is where the repo begins, also through a link', async () => {
  const place = await withRepo();
  const main = join(place, 'main');
  expect(await repoRoots(main)).toEqual([main]);
  expect(await repoRoots(join(main, 'sub', 'deep'))).toEqual([main]);
  await symlink(join(main, 'sub'), join(place, 'link'));
  expect(await repoRoots(join(place, 'link'))).toEqual([main]);
});

test('in a worktree it is its own root, and that of the main checkout', async () => {
  const place = await withRepo();
  const [main, tree] = [join(place, 'main'), join(place, 'tree')];
  git(main, 'worktree', 'add', '-q', tree);
  await mkdir(join(tree, 'sub'));
  expect(await repoRoots(join(tree, 'sub'))).toEqual([tree, main]);
});

// Git takes seconds for this on a busy machine.
test('a submodule is a checkout of its own', async () => {
  const place = await withRepo();
  const main = join(place, 'main');
  git(place, 'clone', '-q', main, 'other');
  git(
    main,
    '-c',
    'protocol.file.allow=always',
    'submodule',
    'add',
    '-q',
    join(place, 'other'),
    'm',
  );
  expect(await repoRoots(join(main, 'm'))).toEqual([join(main, 'm')]);
}, 30_000);

test('a bare repo has no checkout beside it', async () => {
  const place = await withRepo();
  const tree = join(place, 'tree');
  git(place, 'clone', '-q', '--bare', 'main', 'store.git');
  git(join(place, 'store.git'), 'worktree', 'add', '-q', tree);
  expect(await repoRoots(tree)).toEqual([tree]);
});

test('a folder in no repo, or that is not there, has none', async () => {
  expect(await repoRoots(await tempFolder())).toEqual([]);
  expect(await repoRoots('/nowhere/at/all')).toEqual([]);
});

test('a worktree whose main checkout cannot be told is an error, or its own root', async () => {
  const place = await realpath(await tempFolder());
  await writeFile(join(place, '.git'), 'no pointer');
  expect(await repoRoots(place)).toEqual([place]);
  await mkdir(join(place, 'gone', 'commondir'), { recursive: true });
  await writeFile(join(place, '.git'), 'gitdir: gone');
  await expect(repoRoots(place)).rejects.toThrow(SettingsUnreadableError);
});
