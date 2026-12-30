import type { Git } from './open-git.ts';
import { RepoError } from './repo-error.ts';

const within = 60_000;
const unclear = 'git could not say what is in it, so it stays.';

// What git says in full. Everything else is no answer, and without one nothing is removed or cleared.
export const gitSays = async (
  git: Git,
  folder: string,
  args: readonly string[],
): Promise<string> => {
  const { how, output, isCut } = await git.run(folder, args, { within });
  if (how !== 'done' || isCut === true) throw new RepoError(unclear);
  return output;
};
