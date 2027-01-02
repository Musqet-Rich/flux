import { gitSays } from './git-says.ts';
import type { Git } from './open-git.ts';

const quiet = '--no-optional-locks';
const ignored = '!! ';

export interface FilesInGit {
  readonly isClean: boolean;
  // The same, but for files that are missing and were as in the last commit.
  readonly isOnlyLess: boolean;
  // What git ignores.
  readonly not: readonly string[];
}

// Whether there are changes without a commit, new files too, and what git ignores: a whole folder
// under one name if it can. Rejects with RepoError if git cannot say.
export const filesInGit = async (git: Git, folder: string): Promise<FilesInGit> => {
  const said = await gitSays(git, folder, [
    quiet,
    'status',
    '--porcelain',
    '-z',
    '--untracked-files=normal',
    '--ignored=matching',
    '--ignore-submodules=none',
  ]);
  const all = said.split('\0').filter((one) => one !== '');
  const not = all.filter((one) => one.startsWith(ignored));
  return {
    isClean: not.length === all.length,
    isOnlyLess: all.every((one) => one.startsWith(ignored) || one.startsWith(' D ')),
    not: not.map((one) => one.slice(ignored.length)),
  };
};
