import { inBatches } from './in-batches.ts';
import { type Leaving, leaveWorktree } from './leave-worktree.ts';
import type { Standing } from './own-worktrees.ts';
import { RepoError } from './repo-error.ts';
import type { LockParts } from './worktree-lock.ts';

export interface LookedAt {
  readonly folder: string;
  readonly leaving: Leaving;
}

// Whether each of these may go, for who has no log at hand: whether a pull request was merged is not known
// here. One that git cannot say it of stays. Changes nothing.
export const lookAtAll = (its: LockParts, all: readonly Standing[]): Promise<LookedAt[]> =>
  inBatches(all, 4, async ({ folder, session }) => {
    try {
      return { folder, leaving: await leaveWorktree.look(its, { session, folder, merged: [] }) };
    } catch (error) {
      if (!(error instanceof RepoError)) throw error;
      return { folder, leaving: { why: error.message } };
    }
  });
