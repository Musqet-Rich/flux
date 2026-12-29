import type { AboutRepo } from './about-repo.ts';
import type { Git, GitRun } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import { whyGitFailed } from './why-git-failed.ts';

export interface StartPoint {
  // As the remote has it now, or the repo itself if it has none.
  readonly branch: string;
  readonly commit: string;
}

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

const noSuch = (branch: string, where: string): RepoError =>
  new RepoError(`${where} has no branch "${branch}".`);

const refuseOddName = async (git: Git, folder: string, branch: string): Promise<void> => {
  const { how } = await git.run(folder, ['check-ref-format', heads + branch]);
  if (branch.startsWith('-') || how !== 'done') {
    throw new RepoError(`"${branch}" cannot be the name of a branch.`);
  }
};

const inRepo = async (git: Git, folder: string, branch: string): Promise<StartPoint> => {
  const ref = `${heads}${branch}^{commit}`;
  const { how, output } = await git.run(folder, ['rev-parse', '--verify', '--quiet', ref]);
  if (how !== 'done') throw noSuch(branch, 'The repo on this box');
  return { branch, commit: output.trimEnd() };
};

const commitOf = (listed: string, ref: string): string | undefined =>
  listed
    .split('\n')
    .map((line) => line.split('\t'))
    // The line that says which branch HEAD is has that name as well.
    .find(([commit = '', name]) => name === ref && !commit.startsWith('ref: '))?.[0];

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
  const late = `The server did not answer within ${String(Math.round(within / 1000))} seconds.`;
  const until = Date.now() + within;
  const ref = wanted === undefined ? 'HEAD' : heads + wanted;
  const asked = await git.run(folder, ['ls-remote', '--symref', '--', as, ref], { within, mark });
  if (asked.how !== 'done') throw whyGitFailed(asked, late);
  const said = /^ref: refs\/heads\/(?<name>.+)\tHEAD$/mu.exec(asked.output)?.groups?.['name'];
  // A very old server does not say which one is its default.
  const branch = wanted ?? said ?? known;
  const commit = commitOf(asked.output, ref);
  if (branch === undefined || commit === undefined) {
    throw wanted === undefined
      ? new RepoError('The remote has no default branch. It may be empty.')
      : noSuch(wanted, 'The remote');
  }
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
