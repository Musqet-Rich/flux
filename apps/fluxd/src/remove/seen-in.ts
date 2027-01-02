import { diskIn } from './disk-in.ts';
import { notRead } from './not-read.ts';
import { treeOf } from './tree-of.ts';

// What a look at a worktree found.
export interface MayGo {
  // What goes with it and is not in git. A folder has a slash at its end.
  readonly ignored: readonly string[];
  // Another text: something of that came, went or was changed.
  readonly mark: string;
}

export type Seen = { readonly why: string } | MayGo;

// What git cannot say of a worktree that may go by its word: how what it ignores is now, and whether another
// disk is in it.
export const seenIn = (folder: string, ignored: readonly string[], disk: bigint): Seen => {
  try {
    const { disks, mark, missing } = treeOf(folder, disk, ignored);
    const why = diskIn.named(disks);
    if (why !== undefined) return { why };
    return missing.length === 0
      ? { ignored, mark }
      : { why: `What git ignores in it could not be found: ${missing.join(', ')}` };
  } catch (error) {
    const why = notRead(error);
    if (why === undefined) throw error;
    return { why };
  }
};
