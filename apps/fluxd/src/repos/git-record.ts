import { lstat, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { errorCode } from '../error-code.ts';
import type { Git } from './open-git.ts';
import { whyGitFailed } from './why-git-failed.ts';

export interface GitLink {
  // The folder in the repo in which git keeps what is about this worktree alone.
  readonly own: string;
  // When the link was made. One that is made anew at the same place has another.
  readonly stamp: string;
}

// Nothing if there is no such file.
const textOf = async (file: string): Promise<string | undefined> => {
  try {
    return (await readFile(file, 'utf8')).replace(/\n$/u, '');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
};

const tooLong = 'git took too long to say where the repo keeps its worktrees.';

// As git writes a path. On a Mac an accent and its letter are one sign for git, and may be two in the name
// that the folder has: both lead there.
const asGit = (path: string): string =>
  process.platform === 'darwin' ? path.normalize('NFC') : path;

// Waits until the drive has it, and fluxd goes on meanwhile.
const flush = async (path: string, text?: string): Promise<void> => {
  const file = await open(path, text === undefined ? 'r' : 'wx');
  try {
    if (text !== undefined) await file.writeFile(text);
    await file.sync();
  } finally {
    await file.close();
  }
};

const lockOf = (own: string): Promise<string | undefined> => textOf(join(own, 'locked'));

// What git has on a worktree, in the files that `git help gitrepository-layout` names. They are in the repo,
// which may lie on a drive that gives no answer: whoever reads them has git ask it first.
export const gitRecord = {
  // Where git keeps all of the repo, from what it keeps of one worktree.
  commonOf: (own: string): string => dirname(dirname(own)),

  // The same, from a checkout. Rejects with RepoError if git does not say it.
  commonIn: async (git: Git, folder: string): Promise<string> => {
    const ran = await git.run(folder, ['rev-parse', '--git-common-dir']);
    if (ran.how !== 'done') throw whyGitFailed(ran, tooLong);
    return realpath(resolve(folder, ran.output.trimEnd()));
  },

  isSame: (one: string, other: string): boolean => asGit(one) === asGit(other),

  // What the folder of a worktree says itself, without a look into the repo. Nothing if it is none.
  link: async (folder: string): Promise<GitLink | undefined> => {
    const file = join(folder, '.git');
    const found = await lstat(file).catch(() => null);
    const text = found?.isFile() === true ? await readFile(file, 'utf8').catch(() => '') : '';
    const to = /^gitdir: (?<to>[^\n]+)\n?$/u.exec(text)?.groups?.['to'];
    if (!found || to === undefined) return undefined;
    const own = resolve(folder, to);
    return basename(dirname(own)) === 'worktrees'
      ? { own, stamp: String(found.mtimeMs) }
      : undefined;
  },

  // Where git takes the worktree to be, and the reason of its lock, if it has one. Nothing if git does not
  // know it any more.
  read: async (own: string): Promise<{ at: string; lock: string | undefined } | undefined> => {
    const file = await textOf(join(own, 'gitdir'));
    return file === undefined
      ? undefined
      : { at: dirname(resolve(own, file)), lock: await lockOf(own) };
  },

  lockOf,

  // From now on git takes it to be there. Nothing else changes, in the repo or in any folder. `git worktree
  // repair` does this as well, but it also changes the worktrees of others.
  lead: async (own: string, folder: string): Promise<void> => {
    const file = join(own, 'gitdir');
    const next = `${file}.flux`;
    // One that was left there may be shut for writing.
    await rm(next, { force: true });
    await flush(next, `${asGit(join(folder, '.git'))}\n`);
    await rename(next, file);
    await flush(own);
  },
};
