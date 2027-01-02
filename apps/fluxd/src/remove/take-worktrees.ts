import { basename } from 'node:path';

import { gitRecord } from '../repos/git-record.ts';
import { inBatches } from '../repos/in-batches.ts';
import { type OwnWorktrees, ownWorktrees } from '../repos/own-worktrees.ts';
import { lookAtWorktrees, type WorktreesLooked } from './look-at-worktrees.ts';
import { diskIn } from './disk-in.ts';
import type { StaysThere } from './stays-there.ts';
import { takeEmpty } from './take-empty.ts';
import { takeSeen } from './take-seen.ts';
import { withGit } from './with-git.ts';

export interface LeftInGit {
  readonly folder: string;
  // Where git keeps its repo, and where git takes the worktree to be, if that is known.
  // `isHalfMade`: git deletes that only by force.
  readonly inGit:
    | { readonly repo: string; readonly at: string; readonly isHalfMade?: boolean }
    | undefined;
}

export interface WorktreesTaken {
  // Those that are still there, and why.
  readonly staying: readonly (LeftInGit & StaysThere)[];
  // Whether another disk is mounted in their folder, or nobody can say that none is: also in what is not ours.
  readonly hasDisk: boolean;
  // Those that are gone, but git could not be told, such as on a disk that is not connected.
  readonly untold: readonly LeftInGit[];
}

// By the note of it. But forgetting may have been cut off after git was told of another place, and then only that
// one is right.
const inGit = async (
  { notes, isMaking }: OwnWorktrees,
  folder: string,
): Promise<LeftInGit['inGit']> => {
  const note = notes.of(folder);
  // One that was being made has none yet, but its folder is there.
  const link = isMaking(basename(folder)) ? await gitRecord.link(folder) : undefined;
  const own = note?.own ?? link?.own;
  if (own === undefined) return undefined;
  const record = await gitRecord.read(own).catch(() => null);
  return {
    repo: gitRecord.commonOf(own),
    at: record?.at ?? note?.at ?? folder,
    isHalfMade: isMaking(basename(folder)),
  };
};

// Takes away the worktrees that the person has agreed to, each only if nothing in it is nowhere else, by a look
// right before it goes: its agent may have worked until now. git forgets those and no others, and never
// all whose folder it cannot see. `tell` is given what is left before the last that knows of it goes. For who
// holds the data folder, once no agent runs any more.
export const takeWorktrees = async (
  data: string,
  env: NodeJS.ProcessEnv,
  agreed: Pick<WorktreesLooked, 'going' | 'begun' | 'half'>,
  tell: (taken: WorktreesTaken) => void,
): Promise<void> => {
  const places = ownWorktrees(data);
  const { top, notes } = places;
  if (!lookAtWorktrees.areIn(data, top)) return;
  const kept = await withGit(env, places, (its) => takeSeen(its, agreed));
  const gone = notes
    .all()
    .filter((folder) => !places.isThere(folder) && !kept.some(({ was }) => was === folder));
  const untold = await inBatches(gone, 4, async (folder) => ({
    folder,
    inGit: await inGit(places, folder),
  }));
  const staying = await inBatches(kept, 4, async ({ folder, why, was }) => ({
    folder,
    why,
    disk: diskIn.look(folder),
    inGit: await inGit(places, was),
  }));
  tell({ staying, hasDisk: diskIn.look(top) !== undefined, untold });
  for (const { folder } of untold) notes.drop(folder);
  takeEmpty.take(top, true);
};
