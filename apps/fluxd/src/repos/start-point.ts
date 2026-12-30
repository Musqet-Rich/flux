import type { AboutRepo } from './about-repo.ts';
import { askRemote, type StartPoint } from './ask-remote.ts';
import { NoBranchError } from './no-branch-error.ts';
import type { Git, GitRun } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import { whyGitFailed } from './why-git-failed.ts';

export interface StartPointOptions {
  readonly repo: AboutRepo;
  // The branch that was asked for, if any was.
  readonly branch: string | undefined;
  readonly mark?: GitRun['mark'];
  // For all that the remote is asked for, in milliseconds.
  readonly within?: number;
}

const heads = 'refs/heads/';
const minute = 60_000;

const refuseOddName = async (git: Git, folder: string, branch: string): Promise<void> => {
  const { how } = await git.run(folder, ['check-ref-format', heads + branch]);
  if (branch.startsWith('-') || how !== 'done') {
    throw new RepoError(`"${branch}" cannot be the name of a branch.`);
  }
};

const inRepo = async (git: Git, folder: string, branch: string): Promise<StartPoint> => {
  const ref = `${heads}${branch}^{commit}`;
  const { how, output } = await git.run(folder, ['rev-parse', '--verify', '--quiet', ref]);
  if (how !== 'done') throw new NoBranchError(branch, 'The repo on this box');
  return { branch, commit: output.trimEnd() };
};

// Asks the remote first what it has, so that nothing older can pass for it.
const atRemote = async (
  git: Git,
  as: string,
  {
    repo: { folder, branch: known },
    branch: wanted,
    mark = {},
    within = minute,
  }: StartPointOptions,
): Promise<StartPoint> => {
  const late = askRemote.late(within);
  const until = Date.now() + within;
  const asked = await askRemote.list(git, folder, { at: as, branch: wanted, within, mark });
  if (asked.how !== 'done') throw whyGitFailed(asked, late);
  const { branch, commit } = askRemote.startIn(asked.output, wanted, known);
  const refs = `+${heads}${branch}:refs/remotes/${as}/${branch}`;
  const fetched = await git.run(
    folder,
    ['fetch', '--no-write-fetch-head', '--no-recurse-submodules', '--', as, refs],
    { within: Math.max(until - Date.now(), 1), mark },
  );
  // Also if the agent of another session fetches at the same moment, and this one was turned away.
  const has = await git.run(folder, ['cat-file', '-e', `${commit}^{commit}`]);
  if (has.how !== 'done') throw whyGitFailed(fetched, late);
  return { branch, commit };
};

// What a new worktree starts from: the branch that was asked for, or the default one, as the remote
// has it at this moment. Never the local one in its place (4-session-life, 3.5).
export const startPoint = async (git: Git, options: StartPointOptions): Promise<StartPoint> => {
  const { repo, branch } = options;
  if (branch !== undefined) await refuseOddName(git, repo.folder, branch);
  if (repo.remote) return atRemote(git, repo.remote.as, options);
  const own = branch ?? repo.branch;
  if (own === undefined)
    throw new RepoError('The repo has no commit yet, so nothing to start from.');
  return inRepo(git, repo.folder, own);
};
