import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import { findSignIns } from './find-sign-ins.ts';

const box = boxOf();
const key = JSON.stringify({ env: { ANTHROPIC_API_KEY: 'x' } });

// Files in a folder of their own, each with a key in it unless it says something else.
const place = async (files: Readonly<Record<string, string>>): Promise<string> => {
  const root = await realpath(await tempFolder());
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }),
  );
  return root;
};

// The files a key was found in, from the root of the place.
const foundIn = async (
  root: string,
  folder: string,
  accountFolder?: string,
): Promise<readonly string[]> => {
  const start = { folder: join(root, folder), env: { HOME: join(root, 'home') } };
  const found = await findSignIns(
    { ...start, ...(accountFolder !== undefined && { accountFolder }) },
    box,
  );
  return found.map(({ from, file = '' }) => `${from} ${file.slice(root.length + 1)}`);
};

test('the settings of a second account are read from its own folder', async () => {
  const root = await place({ 'home/.claude/settings.json': key, 'two/settings.json': key });
  expect(await foundIn(root, 'work')).toEqual(['person home/.claude/settings.json']);
  expect(await foundIn(root, 'work', join(root, 'two'))).toEqual(['person two/settings.json']);
});

test('in a subfolder the local file of the repo counts, and no shared one above', async () => {
  const root = await place({
    'main/.git/HEAD': '',
    'main/.claude/settings.json': key,
    'main/.claude/settings.local.json': key,
    'main/sub/.claude/settings.local.json': key,
    'main/sub/deep/.claude/settings.json': key,
    'main/sub/deep/.claude/settings.local.json': key,
  });
  expect(await foundIn(root, 'main/sub/deep')).toEqual([
    'repo main/sub/deep/.claude/settings.json',
    'repo main/sub/deep/.claude/settings.local.json',
    'repo main/.claude/settings.local.json',
  ]);
});

test('in a worktree the local file of the main checkout counts too', async () => {
  const root = await place({
    'main/.git/worktrees/tree/commondir': '../..\n',
    'main/.claude/settings.json': key,
    'main/.claude/settings.local.json': key,
    'tree/.git': 'gitdir: ../main/.git/worktrees/tree\n',
    'tree/.claude/settings.json': key,
  });
  expect(await foundIn(root, 'tree')).toEqual([
    'repo tree/.claude/settings.json',
    'repo main/.claude/settings.local.json',
  ]);
});

test('in no repo only the folder itself is looked at', async () => {
  const files = { 'a/.claude/settings.local.json': key, 'a/b/.claude/settings.local.json': key };
  expect(await foundIn(await place(files), 'a/b')).toEqual([
    'repo a/b/.claude/settings.local.json',
  ]);
});

test('one file that is reached by two ways is told once, and the person’s as theirs', async () => {
  const root = await place({
    'main/.git/HEAD': '',
    'main/.claude/settings.local.json': key,
    'dotfiles/.claude/settings.json': key,
    'home/read.me': '',
  });
  await symlink(join(root, 'main'), join(root, 'link'));
  await symlink(join(root, 'dotfiles', '.claude'), join(root, 'home', '.claude'));
  expect(await foundIn(root, 'link')).toEqual([
    'person home/.claude/settings.json',
    'repo link/.claude/settings.local.json',
  ]);
  expect(await foundIn(root, 'dotfiles')).toEqual(['person home/.claude/settings.json']);
});
