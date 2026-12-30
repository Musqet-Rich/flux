import type { CommandArgs, Repo } from '@flux/protocol';

import { repoChoice } from './repo-choice.ts';

// Where a session is to work: in a repo, or else in a folder.
export interface WorkPlace {
  // Empty for the folder above the repos.
  path: string;
  repo: Repo | undefined;
  // Empty for the usual one of the repo.
  branch: string;
}

type Args = Pick<CommandArgs['session.open'], 'repo' | 'branch' | 'worktree'>;

// In a repo it always gets a worktree: nobody asks here for the folder that others work in too.
const argsOf = ({ path, repo, branch }: WorkPlace, box: string): Args => {
  if (repo === undefined) return path === '' ? {} : { repo: { box, folder: path } };
  return {
    repo,
    ...(typeof repo.remote !== 'string' && { worktree: true }),
    ...(branch !== '' && { branch }),
  };
};

// What its box has to have for it. An older one would start in the folder itself.
const needs = ({ repo }: WorkPlace): readonly string[] | undefined =>
  repo === undefined ? undefined : ['worktree'];

// For saying that it cannot.
const nameOf = ({ path, repo }: WorkPlace): { where: string; isRepo: boolean } =>
  repo === undefined
    ? { where: path, isRepo: false }
    : { where: repoChoice.fullName(repo), isRepo: true };

export const workPlace = { argsOf, needs, nameOf };
