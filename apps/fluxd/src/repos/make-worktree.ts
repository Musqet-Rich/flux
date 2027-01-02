import { lstat, mkdir, realpath, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AboutRepo } from './about-repo.ts';
import type { Git, GitRun } from './open-git.ts';
import type { StartPoint } from './ask-remote.ts';
import { gitRecord } from './git-record.ts';
import { startPoint } from './start-point.ts';
import { whyGitFailed } from './why-git-failed.ts';
import { worktreeBranch } from './worktree-branch.ts';
import { type LockParts, worktreeLock } from './worktree-lock.ts';

export interface WorktreeAsk {
  // Where it is to be. What is there is a try that was not finished, and goes.
  readonly path: string;
  readonly repo: AboutRepo;
  readonly branch: string | undefined;
  readonly tag: string;
  readonly mark?: GitRun['mark'];
  readonly fetchWithin?: number;
}

export interface Worktree {
  readonly folder: string;
  readonly repo: Pick<AboutRepo, 'folder' | 'remote'>;
  readonly branch: string;
  // For the person: what it is and what it starts from.
  readonly text: string;
}

const checkout: GitRun = { within: 10 * 60_000 };
const tooLong = 'It took more than ten minutes to write the files.';

// Takes away what an unfinished try has left. Other worktrees whose folder cannot be seen now, as
// their disk is not there, are not forgotten with it.
const clear = async ({ git, places }: LockParts, { path, repo }: WorktreeAsk): Promise<void> => {
  await rm(path, { recursive: true, force: true, maxRetries: 3 });
  await git.run(repo.folder, ['worktree', 'remove', '--force', '--force', path]);
  // So git has one that it was about to forget, if that was cut short.
  const lost = places.nowhere(await realpath(places.top), path);
  await git.run(repo.folder, ['worktree', 'remove', '--force', '--force', lost]);
  // It was about the one before.
  places.notes.drop(path);
};

const add = async (git: Git, ask: WorktreeAsk, { branch, commit }: StartPoint): Promise<string> => {
  const { path, repo, tag, mark = {} } = ask;
  const { folder } = repo;
  const wanted = ask.branch === undefined ? undefined : branch;
  const own = await worktreeBranch(git, {
    folder,
    commit,
    wanted,
    tag,
    remote: repo.remote?.as,
  });
  const made = await git.run(
    folder,
    ['worktree', 'add', '--no-track', '-B', own, '--', path, commit],
    { ...checkout, mark },
  );
  if (made.how !== 'done') throw whyGitFailed(made, tooLong);
  if (repo.remote && own === wanted) {
    // A pull and a push then go there. A new branch gets its own place with its first push.
    await git.run(folder, ['branch', `--set-upstream-to=${repo.remote.as}/${branch}`, '--', own]);
  }
  return own;
};

const textOf = ({ repo, branch: wanted }: WorktreeAsk, own: string, from: string): string => {
  const begins =
    repo.remote === undefined
      ? `It starts from "${from}" as it is on this box, because the repo has no remote that another computer could reach.`
      : `It starts from "${from}" of ${repo.remote.name}, as the remote has it now.`;
  const other =
    wanted === undefined || own === wanted
      ? ''
      : ` "${wanted}" itself is in use on this box, or is not there as the remote has it, so it is left alone.`;
  return `This session has a folder of its own, on the branch "${own}". ${begins}${other}`;
};

// They are left out, as each may come from any server that the repo names.
const onSubmodules = async (path: string): Promise<string> => {
  const found = await lstat(join(path, '.gitmodules')).catch(() => null);
  return found?.isFile() === true
    ? ' The repo has submodules. They were not fetched, so their folders are empty.'
    : '';
};

// Makes a worktree of a repo on this box. Neither the main checkout nor another worktree changes.
// Rejects with RepoError, and then its folder is gone. A branch that was made or moved ahead for it can
// stay, and the next try uses that.
export const makeWorktree = async (its: LockParts, ask: WorktreeAsk): Promise<Worktree> => {
  const { git, inTurn } = its;
  const { path, repo, branch, mark, fetchWithin } = ask;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const start = await startPoint(git, {
    repo,
    branch,
    ...(mark && { mark }),
    ...(fetchWithin !== undefined && { within: fetchWithin }),
  });
  return inTurn(await gitRecord.commonIn(git, repo.folder), async () => {
    await clear(its, ask);
    try {
      const own = await add(git, ask, start);
      await worktreeLock.put(its, path);
      const text = textOf(ask, own, start.branch) + (await onSubmodules(path));
      return { folder: path, repo, branch: own, text };
    } catch (error) {
      await clear(its, ask).catch(() => {});
      throw error;
    }
  });
};
