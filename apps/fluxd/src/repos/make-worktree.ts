import { lstat, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AboutRepo } from './about-repo.ts';
import type { Git, GitRun } from './open-git.ts';
import { gitRecord } from './git-record.ts';
import { startPoint } from './start-point.ts';
import { unfinished } from './unfinished.ts';
import { whyGitFailed } from './why-git-failed.ts';
import { worktreeBranch } from './worktree-branch.ts';
import { type LockParts, worktreeLock } from './worktree-lock.ts';

export interface WorktreeAsk {
  // Where it is to be, under a name that `pathOf` gives. If something is there, that stays, and it gets the
  // next number that is free.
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

const add = async (
  git: Git,
  ask: WorktreeAsk,
  { branch, commit }: Awaited<ReturnType<typeof startPoint>>,
): Promise<string> => {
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

const besideOf = ({ isThere }: LockParts['places'], path: string, folder: string): string =>
  folder !== path && isThere(path)
    ? ` There was something at ${path} already, where it was to be. That stays there as it is.`
    : '';

// Makes a worktree of a repo on this box. Neither the main checkout nor another worktree changes. It is made
// beside its place, under a name that only fluxd gives, and moved there once it is whole. So nothing at the
// place itself is ever deleted: somebody may have put a folder back there. `open-git.ts` has hooks turned
// off, so none gets to see the other name. A filter such as that of Git LFS runs in the folder while it has it.
// Rejects with RepoError, and then its folder is gone, or goes with the next one in this repo. A branch that was made or moved ahead for it can
// stay, and the next try uses that.
export const makeWorktree = async (its: LockParts, ask: WorktreeAsk): Promise<Worktree> => {
  const { git, places, inTurn } = its;
  const { path, repo, branch, mark, fetchWithin } = ask;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const start = await startPoint(git, {
    repo,
    branch,
    ...(mark && { mark }),
    ...(fetchWithin !== undefined && { within: fetchWithin }),
  });
  const common = await gitRecord.commonIn(git, repo.folder);
  return inTurn(common, async () => {
    // Their branches are free then. If it cannot be done, that is no reason not to make this one.
    await worktreeLock.forgetEarlier(its, common, path);
    await unfinished.sweep(its, common).catch(() => {});
    const making = places.makingFor(path);
    try {
      const own = await add(git, { ...ask, path: making }, start);
      const more = await onSubmodules(making);
      const folder = await worktreeLock.place(its, making, path);
      const text = textOf(ask, own, start.branch) + more + besideOf(places, path, folder);
      return { folder, repo, branch: own, text };
    } catch (error) {
      await unfinished.undo(its, making).catch(() => {});
      throw error;
    }
  });
};
