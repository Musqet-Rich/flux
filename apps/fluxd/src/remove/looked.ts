import { StartError } from '../start-error.ts';
import { type DataToTake, dataToTake } from './data-to-take.ts';
import { lookBeforeRemove, type ReadyToRemove } from './look-before-remove.ts';
import { lookAtWorktrees, type WorktreesLooked } from './look-at-worktrees.ts';
import { notRead } from './not-read.ts';
import type { ToRemove } from './to-remove.ts';
import { visible } from './visible.ts';

// Nothing is changed by a look, so what the system says against one is no trouble with a deletion.
const looking = async <T>(look: () => Promise<T>): Promise<T> => {
  try {
    return await look();
  } catch (error) {
    const why = notRead(error);
    if (why === undefined) throw error;
    throw new StartError(`${visible(why)} Nothing was changed.`);
  }
};

export const looked = {
  before: (at: ToRemove): Promise<ReadyToRemove> => looking(() => lookBeforeRemove(at)),
  data: (at: ToRemove, ready: ReadyToRemove): Promise<DataToTake> =>
    looking(() => dataToTake(at, ready)),
  // The worktrees once more, when fluxd has ended already. Or why not.
  again: async (env: ToRemove['env'], data: string): Promise<WorktreesLooked | string> => {
    try {
      return await lookAtWorktrees.look({ env, print: () => {} }, data);
    } catch (error) {
      const why = notRead(error);
      if (why !== undefined) return visible(why);
      if (error instanceof StartError) return 'git does not work any more.';
      throw error;
    }
  },
} as const;
