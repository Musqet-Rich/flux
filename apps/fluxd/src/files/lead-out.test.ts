import { mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { folderWorld, tryToLeadOut } from '../../test/folder-world.ts';
import { RepoError } from '../repos/repo-error.ts';

const notFound = { code: 'not_found' };
const codeOf = (error: unknown): unknown => (error instanceof RepoError ? error.code : error);

test('nothing that is asked for leads out of the folder', async () => {
  const world = await folderWorld();
  const { folder, outside, files } = world;
  tryToLeadOut(world);
  const socket = createServer().listen(join(folder, 'socket'));
  onTestFinished(() => {
    socket.close();
  });
  const { files: rows } = await files.list(folder);
  expect(rows).toEqual([
    { name: 'deep', type: 'folder' },
    { name: 'pipe', type: 'other' },
    { name: 'socket', type: 'other' },
    ...['deep', 'device', 'file', 'folder', 'git', 'itself'].map((to) => ({
      name: `to-${to}`,
      type: 'link',
    })),
  ]);
  expect(await files.list(folder, 'deep')).toEqual({ files: [], isCut: false });
  const ways =
    `.. ../outside ../outside/secret deep/../../outside/secret ./deep deep// . / ~ ${outside}
    ${outside}/secret /dev/zero a\0b ${'x'.repeat(5000)} to-file to-folder to-folder/secret to-device
    to-itself to-deep/.git/config .git .git/config .GIT/config deep/.git/config to-git/config pipe
    socket pipe/a nowhere nowhere/a \\xE9`.split(/\s+/u);
  const each = ways.flatMap((path) => [
    files.list(folder, path).catch(codeOf),
    files.read(folder, { path, from: 0 }).catch(codeOf),
  ]);
  expect(new Set(await Promise.all(each))).toEqual(new Set(['not_found']));
});

test('a link that is put into the way after the first look leads nowhere', async () => {
  const world = await folderWorld();
  const { folder, outside, write, before, files } = world;
  write('sub/secret', 'mine');
  write('secret', 'mine');
  // Just before git is asked what it ignores.
  const swap = (name: string, to: string): void => {
    const path = join(folder, name);
    before(`[ -L "${path}" ] || { mv "${path}" "${path}-old"; ln -s "${to}" "${path}"; }`);
  };
  swap('sub', outside);
  await expect(files.read(folder, { path: 'sub/secret', from: 0 })).rejects.toMatchObject(notFound);
  swap('secret', join(outside, 'secret'));
  await expect(files.read(folder, { path: 'secret', from: 0 })).rejects.toMatchObject(notFound);
  write('other/secret', 'mine');
  swap('other', outside);
  await expect(files.list(folder, 'other')).rejects.toMatchObject(notFound);
});

test('a folder that was made for the session is not left for a link in its place', async () => {
  const { data, outside, files } = await folderWorld();
  const own = join(data, 'worktrees', 'one-1');
  mkdirSync(own, { recursive: true });
  expect(await files.list(own)).toEqual({ files: [], isCut: false });
  renameSync(own, `${own}-old`);
  symlinkSync(outside, own);
  await expect(files.list(own)).rejects.toMatchObject(notFound);
  await expect(files.read(own, { path: 'secret', from: 0 })).rejects.toMatchObject(notFound);
});

test('nobody gets into what fluxd keeps for itself, also from the home folder', async () => {
  const { home, open } = await folderWorld();
  const data = join(home, '.kept');
  mkdirSync(join(data, 'worktrees', 'one-1'), { recursive: true });
  writeFileSync(join(data, 'key'), 'hunter2');
  const { files } = open({ folder: data });
  expect((await files.list(home)).files.map(({ name }) => name)).not.toContain('.kept');
  const ways = ['.kept', '.kept/key', '.KEPT/key', '.kept/worktrees'].flatMap((path) => [
    files.list(home, path).catch(codeOf),
    files.read(home, { path, from: 0 }).catch(codeOf),
  ]);
  expect(new Set(await Promise.all(ways))).toEqual(new Set(['not_found']));
  await expect(files.read(data, { path: 'key', from: 0 })).rejects.toMatchObject(notFound);
  await expect(files.list(join(data, 'worktrees'))).rejects.toMatchObject(notFound);
  // A worktree is in there too, and its session gets what is in it.
  writeFileSync(join(data, 'worktrees', 'one-1', 'a.txt'), 'a');
  expect((await files.list(join(data, 'worktrees', 'one-1'))).files).toHaveLength(1);
});
