import { stat } from 'node:fs/promises';

import { RepoError } from './repo-error.ts';
import type { Ran } from './run-program.ts';
import { whyGitFailed } from './why-git-failed.ts';

const refuseMissing = async (top: string): Promise<void> => {
  const found = await stat(top).catch(() => null);
  if (found?.isDirectory() !== true) {
    throw new RepoError('The folder for the repos is not there on this box.');
  }
};

// Asks for the repo of this name with the box's own access: https, then ssh. Rejects with RepoError if
// neither lets it in, or if `top` is gone, the folder of the repos, in which git is to start. `late`:
// what to say if it took too long.
export const eitherWay = async (
  { top, name, late }: { readonly top: string; readonly name: string; readonly late: string },
  ask: (address: string) => Promise<Ran>,
): Promise<Ran> => {
  await refuseMissing(top);
  const first = await ask(`https://${name}`);
  if (first.how === 'done') return first;
  if (first.how !== 'failed') throw whyGitFailed(first, late);
  const slash = name.indexOf('/');
  const second = await ask(`git@${name.slice(0, slash)}:${name.slice(slash + 1)}`);
  if (second.how === 'done') return second;
  const [https, ssh] = [first, second].map((ran) => whyGitFailed(ran, late).message);
  throw new RepoError(
    https === ssh ? `${https}` : `Over https: ${String(https)} Over ssh: ${String(ssh)}`,
  );
};
