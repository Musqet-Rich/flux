import { join } from 'node:path';

import { inBatches } from '../repos/in-batches.ts';
import { inTurn } from '../repos/in-turn.ts';
import { leaveWorktree } from '../repos/leave-worktree.ts';
import { openGit } from '../repos/open-git.ts';
import { ownWorktrees } from '../repos/own-worktrees.ts';
import { RepoError } from '../repos/repo-error.ts';

export interface Unsaved {
  readonly folder: string;
  // Why it may be nowhere else, as a sentence.
  readonly why: string;
}

// The worktrees in this data folder with work that is nowhere else, as far as git can say. Changes
// nothing. Whether a pull request was merged is not known here.
export const unsavedWork = async (
  data: string,
  env: NodeJS.ProcessEnv,
  print: (line: string) => void,
): Promise<Unsaved[]> => {
  const git = openGit({ env });
  const its = { git, places: ownWorktrees(data), inTurn: inTurn() };
  const all = await its.places.all();
  // Git is asked about each, which can take a while.
  if (all.length > 0) print(`Looking for unsaved work in ${join(data, 'worktrees')} …`);
  const found = await inBatches(all, 4, async ({ folder, session }): Promise<Unsaved[]> => {
    try {
      const leaving = await leaveWorktree.look(its, { session, folder, merged: [] });
      return 'why' in leaving ? [{ folder, why: leaving.why }] : [];
    } catch (error) {
      if (!(error instanceof RepoError)) throw error;
      return [{ folder, why: error.message }];
    }
  });
  git.close();
  return found.flat().toSorted((a, b) => (a.folder < b.folder ? -1 : 1));
};
