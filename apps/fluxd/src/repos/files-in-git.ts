import { gitSays } from './git-says.ts';
import type { Git } from './open-git.ts';

const quiet = '--no-optional-locks';
const ignored = '!! ';

// Whether there are changes without a commit, new files too, and what git ignores: a whole folder
// under one name if it can. Rejects with RepoError if git cannot say.
export const filesInGit = async (
  git: Git,
  folder: string,
): Promise<{ isClean: boolean; not: string[] }> => {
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
  return { isClean: not.length === all.length, not: not.map((one) => one.slice(ignored.length)) };
};
