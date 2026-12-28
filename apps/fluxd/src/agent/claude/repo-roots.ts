import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { unlessMissing } from './unless-missing.ts';

// The folder that holds `.git`, from this one upwards.
const rootAbove = async (folder: string): Promise<string | undefined> => {
  const git = join(folder, '.git');
  if (await unlessMissing(git, stat(git))) return folder;
  const above = dirname(folder);
  return above === folder ? undefined : rootAbove(above);
};

// In a worktree `.git` is a file that names a folder inside the main checkout's own `.git`. A
// submodule has such a file too, but is a checkout of its own.
const mainCheckout = async (root: string): Promise<string | undefined> => {
  const git = join(root, '.git');
  if ((await stat(git)).isDirectory()) return undefined;
  const named = /^gitdir: (.+)$/mu.exec(await readFile(git, 'utf8'))?.[1];
  if (named === undefined) return undefined;
  const own = resolve(root, named);
  const pointer = join(own, 'commondir');
  const common = await unlessMissing(pointer, readFile(pointer, 'utf8'));
  if (common === undefined) return undefined;
  const shared = resolve(own, common.trim());
  // A bare repo has no checkout beside it.
  return basename(shared) === '.git' ? dirname(shared) : undefined;
};

// Where a folder's repo begins and, in a worktree, where its main checkout does. Empty when it
// is in no repo. It only reads what git keeps there, and runs nothing.
export const repoRoots = async (folder: string): Promise<readonly string[]> => {
  const real = await unlessMissing(folder, realpath(folder));
  const root = real === undefined ? undefined : await rootAbove(real);
  if (root === undefined) return [];
  const main = await unlessMissing(root, mainCheckout(root));
  return main === undefined ? [root] : [root, main];
};
