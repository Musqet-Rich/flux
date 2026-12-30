import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { FolderWorld } from '../../test/folder-world.ts';
import { folderWorld } from '../../test/folder-world.ts';

// A repo with a secret that it ignores, in the folder of the session or right below it.
const withSecret = async (repo: string): Promise<FolderWorld> => {
  const world = await folderWorld();
  world.git(world.folder, 'init', '--quiet', repo);
  world.write(`${repo}/.gitignore`, '.env\n');
  world.write(`${repo}/.env`, 'hunter2');
  world.write(`${repo}/sub/a.txt`, 'a');
  return world;
};

const cannotTell = {
  code: 'failed',
  message: expect.stringContaining('git cannot read the repo') as string,
};

const headGone = ({ write }: FolderWorld, repo: string): void => {
  write(`${repo}/.git/HEAD`, '');
};
const calledBare = ({ git, folder }: FolderWorld, repo: string): void => {
  git(join(folder, repo), 'config', 'core.bare', 'true');
};
test.each([
  ['its HEAD is empty', headGone],
  ['it is called bare', calledBare],
])('nothing of a repo is shown if %s, as nobody can say what it ignores', async (_, spoil) => {
  const world = await withSecret('.');
  const { folder, files } = world;
  expect((await files.list(folder)).files.map(({ name }) => name)).not.toContain('.env');
  spoil(world, '.');
  await expect(files.list(folder)).rejects.toMatchObject(cannotTell);
  await expect(files.list(folder, 'sub')).rejects.toMatchObject(cannotTell);
  await expect(files.read(folder, { path: '.env', from: 0 })).rejects.toMatchObject(cannotTell);
});

test('a repo above a broken one does not answer for it', async () => {
  const world = await withSecret('inner');
  const { folder, files, git, write } = world;
  git(folder, 'init', '--quiet');
  write('beside.txt', 'a');
  headGone(world, 'inner');
  await expect(files.list(folder, 'inner')).rejects.toMatchObject(cannotTell);
  await expect(files.list(folder, 'inner/sub')).rejects.toMatchObject(cannotTell);
  const secret = files.read(folder, { path: 'inner/.env', from: 0 });
  await expect(secret).rejects.toMatchObject(cannotTell);
  // All around it is shown as before.
  expect((await files.list(folder)).files.map(({ name }) => name)).toEqual(['inner', 'beside.txt']);
});

test('nothing of a repo is shown on a box without git', async () => {
  const { folder, files, program } = await withSecret('.');
  program('git', '#!/nowhere/at/all\n');
  await expect(files.list(folder)).rejects.toMatchObject({ code: 'failed' });
});

test('a worktree whose repo is gone shows nothing', async () => {
  const { folder, files, write } = await folderWorld();
  mkdirSync(join(folder, 'sub'));
  write('.env', 'hunter2');
  writeFileSync(join(folder, '.git'), 'gitdir: /nowhere/at/all\n');
  await expect(files.list(folder)).rejects.toMatchObject(cannotTell);
  await expect(files.list(folder, 'sub')).rejects.toMatchObject(cannotTell);
});

test('the worktree of a session that has lost its .git shows nothing', async () => {
  const { data, git, files } = await folderWorld();
  const own = join(data, 'worktrees', 'one');
  mkdirSync(own, { recursive: true });
  git(own, 'init', '--quiet');
  writeFileSync(join(own, '.gitignore'), '.env\n');
  writeFileSync(join(own, '.env'), 'hunter2');
  expect((await files.list(own)).files.map(({ name }) => name)).toEqual(['.gitignore']);
  rmSync(join(own, '.git'), { recursive: true });
  await expect(files.list(own)).rejects.toMatchObject(cannotTell);
  await expect(files.read(own, { path: '.env', from: 0 })).rejects.toMatchObject(cannotTell);
});

test('nor does a repo whose list of what it leaves out cannot be read', async () => {
  const { folder, files } = await withSecret('.');
  chmodSync(join(folder, '.gitignore'), 0);
  await expect(files.list(folder)).rejects.toMatchObject(cannotTell);
  await expect(files.read(folder, { path: '.env', from: 0 })).rejects.toMatchObject(cannotTell);
});
