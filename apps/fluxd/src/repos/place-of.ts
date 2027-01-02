import { realpath } from 'node:fs/promises';

import type { Git } from './open-git.ts';

interface Place {
  // Where git keeps all of the repo, and what of it is about this worktree alone.
  readonly common: string;
  readonly own: string;
}

// Nothing if this is not a worktree beside the main checkout.
export const placeOf = async (git: Git, folder: string): Promise<Place | undefined> => {
  const asked = ['--show-toplevel', '--git-dir', '--git-common-dir'];
  const { how, output } = await git.run(folder, ['rev-parse', '--path-format=absolute', ...asked]);
  const [top, own = '', common = '', ...more] = output.trimEnd().split('\n');
  const isWhole = how === 'done' && more.length === 0 && own !== '' && common !== '';
  return isWhole && top === (await realpath(folder)) && own !== common
    ? { own, common }
    : undefined;
};
