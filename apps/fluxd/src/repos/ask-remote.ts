import { NoBranchError } from './no-branch-error.ts';
import type { Git, GitRun } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import type { Ran } from './run-program.ts';

export interface StartPoint {
  // As the remote has it now, or the repo itself if it has none.
  readonly branch: string;
  readonly commit: string;
}

export interface RemoteAsk {
  // What the repo calls the remote, or an address.
  readonly at: string;
  // The branch that was asked for, if any was.
  readonly branch: string | undefined;
  readonly within: number;
  readonly mark?: GitRun['mark'];
}

const heads = 'refs/heads/';

const refOf = (branch: string | undefined): string =>
  branch === undefined ? 'HEAD' : heads + branch;

const commitOf = (listed: string, ref: string): string | undefined =>
  listed
    .split('\n')
    .map((line) => line.split('\t'))
    // The line that says which branch HEAD is has that name as well.
    .find(([commit = '', name]) => name === ref && !commit.startsWith('ref: '))?.[0];

// Asks a remote what it has at this moment, and stores nothing.
const list = (
  git: Git,
  folder: string,
  { at, branch, within, mark = {} }: RemoteAsk,
): Promise<Ran> =>
  git.run(folder, ['ls-remote', '--symref', '--', at, refOf(branch)], { within, mark });

// Where a worktree starts by that answer. `known`: the default branch, as far as this box knows.
const startIn = (listed: string, wanted: string | undefined, known?: string): StartPoint => {
  const said = /^ref: refs\/heads\/(?<name>.+)\tHEAD$/mu.exec(listed)?.groups?.['name'];
  // A very old server does not say which one is its default.
  const branch = wanted ?? said ?? known;
  const commit = commitOf(listed, refOf(wanted));
  if (branch === undefined || commit === undefined) {
    throw wanted === undefined
      ? new RepoError('The remote has no default branch. It may be empty.')
      : new NoBranchError(wanted, 'The remote');
  }
  return { branch, commit };
};

const late = (within: number): string =>
  `The server did not answer within ${String(Math.round(within / 1000))} seconds.`;

export const askRemote = { list, startIn, late };
