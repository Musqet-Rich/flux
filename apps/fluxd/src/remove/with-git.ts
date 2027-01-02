import { inTurn } from '../repos/in-turn.ts';
import { openGit } from '../repos/open-git.ts';
import type { OwnWorktrees } from '../repos/own-worktrees.ts';
import { disks } from './disks.ts';
import type { Looking } from './seen-by-git.ts';

// Does this with the git of this environment, which ends with it. The folder for the worktrees has to be there.
export const withGit = async <T>(
  env: NodeJS.ProcessEnv,
  places: OwnWorktrees,
  step: (its: Looking) => Promise<T>,
): Promise<T> => {
  const git = openGit({ env });
  try {
    return await step({ git, places, inTurn: inTurn(), disk: disks.of(places.top) });
  } finally {
    git.close();
  }
};
