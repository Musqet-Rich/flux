import { appendFileSync, chmodSync, renameSync, rmSync, symlinkSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { folderWorld } from '../../test/folder-world.ts';

const textOf = ({ data }: { data: string }): string => Buffer.from(data, 'base64url').toString();

test('a folder in no repo is shown, folders first and then by name', async () => {
  const { folder, files, write } = await folderWorld();
  write('b.txt', 'four');
  write('A.txt');
  write('c d [1]*/é.txt', 'é');
  write('.env.example', 'a');
  symlinkSync('b.txt', join(folder, 'latest'));
  expect(await files.list(folder)).toEqual({
    files: [
      { name: 'c d [1]*', type: 'folder' },
      { name: '.env.example', type: 'file', size: 1 },
      { name: 'A.txt', type: 'file', size: 0 },
      { name: 'b.txt', type: 'file', size: 4 },
      { name: 'latest', type: 'link' },
    ],
    isCut: false,
  });
  const inner = { files: [{ name: 'é.txt', type: 'file', size: 2 }], isCut: false };
  expect(await files.list(folder, 'c d [1]*')).toEqual(inner);
  const part = await files.read(folder, { path: 'c d [1]*/é.txt', from: 0 });
  expect([textOf(part), part.size]).toEqual(['é', 2]);
});

test('what git ignores is neither listed nor read, and what it knows is', async () => {
  const { folder, files, write, git } = await folderWorld();
  git(folder, 'init', '--quiet');
  write('.gitignore', '*.log\nbuild/\n');
  write('build/out.js');
  write('src/a.ts');
  write('src/a.log');
  write('src/kept.log');
  // A repo in the repo has rules of its own.
  git(folder, 'init', '--quiet', 'inner');
  write('inner/a.log');
  write('inner/.gitignore', '*.ts');
  write('inner/a.ts');
  git(folder, 'add', '--force', 'src/kept.log');
  const names = async (path?: string): Promise<string[]> =>
    (await files.list(folder, path)).files.map(({ name }) => name);
  expect(await names()).toEqual(['inner', 'src', '.gitignore']);
  expect(await names('src')).toEqual(['a.ts', 'kept.log']);
  expect(await names('inner')).toEqual(['.gitignore', 'a.log']);
  expect(await names('build')).toEqual([]);
  const ignored = files.read(folder, { path: 'build/out.js', from: 0 });
  await expect(ignored).rejects.toMatchObject({ code: 'not_found' });
});

test('a repo above the folder that ignores all of it takes nothing away', async () => {
  const { folder, top, files, write, git } = await folderWorld();
  git(top, 'init', '--quiet');
  write('../.gitignore', '*\n');
  write('sub/a.txt', 'a');
  expect(await files.list(folder)).toMatchObject({ files: [{ name: 'sub' }] });
  expect(await files.list(folder, 'sub')).toMatchObject({ files: [{ name: 'a.txt' }] });
  expect(textOf(await files.read(folder, { path: 'sub/a.txt', from: 0 }))).toBe('a');
});

test('without git on the box a folder is shown all the same', async () => {
  const { folder, open, write, home } = await folderWorld();
  write('a.txt');
  const { files } = open({ env: { PATH: home } });
  expect(await files.list(folder)).toMatchObject({ files: [{ name: 'a.txt' }] });
});

test('a large file comes in parts, and says when it is no longer the same', async () => {
  const { folder, files, write } = await folderWorld();
  const text = 'abcdefg'.repeat(30_000);
  write('a.txt', text);
  const first = await files.read(folder, { path: 'a.txt', from: 0 });
  const second = await files.read(folder, { path: 'a.txt', from: 180_000 });
  expect(textOf(first) + textOf(second)).toBe(text);
  expect([first.size, second.size, second.version]).toEqual([210_000, 210_000, first.version]);
  const past = await files.read(folder, { path: 'a.txt', from: 210_001 });
  expect(past).toEqual({ ...first, data: '' });
  appendFileSync(join(folder, 'a.txt'), '!');
  const third = await files.read(folder, { path: 'a.txt', from: 180_000 });
  expect(third.version).not.toBe(first.version);
  truncateSync(join(folder, 'a.txt'), 20 * 1_048_576 + 1);
  const large = files.read(folder, { path: 'a.txt', from: 0 });
  await expect(large).rejects.toMatchObject({ code: 'too_much' });
});

test('of a folder with thousands of names the first are shown, without the ignored ones', async () => {
  const { folder, files, write, git } = await folderWorld();
  git(folder, 'init', '--quiet');
  write('.gitignore', '.gitignore\na*');
  const names = Array.from({ length: 2001 }, (_, at) => `b${String(at).padStart(4, '0')}`);
  for (const name of ['a1', 'a2', ...names]) write(name);
  const { files: rows, isCut } = await files.list(folder);
  expect(rows.map(({ name }) => name)).toEqual(names.slice(0, 2000));
  expect(isCut).toBe(true);
  rmSync(join(folder, 'b0000'));
  expect((await files.list(folder)).isCut).toBe(false);
});

test('what is shut or gone says so, and nothing of where it is', async () => {
  const { folder, files, write } = await folderWorld();
  write('shut.txt', 'hunter2');
  chmodSync(join(folder, 'shut.txt'), 0);
  await expect(files.read(folder, { path: 'shut.txt', from: 0 })).rejects.toMatchObject({
    code: 'failed',
    message: 'Flux may not read this on the box: it is shut for it.',
  });
  renameSync(folder, `${folder}-moved`);
  await expect(files.list(folder)).rejects.toMatchObject({ code: 'no_folder' });
});
