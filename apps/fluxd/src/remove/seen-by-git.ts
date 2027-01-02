import type { Git } from '../repos/open-git.ts';
import { lookAtAll } from '../repos/look-at-all.ts';
import type { Leaving } from '../repos/leave-worktree.ts';
import type { Standing } from '../repos/own-worktrees.ts';
import type { LockParts } from '../repos/worktree-lock.ts';
import { lookAtBegun } from './look-at-begun.ts';
import { notRead } from './not-read.ts';
import { type Seen, seenIn } from './seen-in.ts';

export interface SeenAt {
  readonly folder: string;
  readonly seen: Seen;
}

// A worktree that may go by git's word and by what is on the disk, and how it is taken away.
type Ready = Extract<Leaving, { take: unknown }>;

export interface Looking extends LockParts {
  // That of the folder for the worktrees.
  readonly disk: bigint;
}

type Looked = SeenAt & { readonly ready?: Ready };

// One with something in it that cannot be read stays, and keeps none of the others.
const orNotRead = async (folder: string, look: () => Promise<Looked>): Promise<Looked> => {
  try {
    return await look();
  } catch (error) {
    const why = notRead(error);
    if (why === undefined) throw error;
    return { folder, seen: { why } };
  }
};

const lookAtStanding = async (its: Looking, one: Standing): Promise<Looked> => {
  const { folder } = one;
  const [looked] = await lookAtAll(its, [one]);
  if (looked === undefined) return { folder, seen: { why: 'It could not be looked at.' } };
  const { leaving } = looked;
  if ('why' in leaving) return { folder, seen: leaving };
  return { folder, seen: seenIn(folder, leaving.ignored, its.disk), ready: leaving };
};

// Looks at one that stands. `ready` is there if it may go.
const standing = (its: Looking, one: Standing): Promise<Looked> =>
  orNotRead(one.folder, () => lookAtStanding(its, one));

// Looks at one whose removal had begun.
const begun = (git: Git, put: string, disk: bigint): Promise<SeenAt> =>
  orNotRead(put, async () => ({ folder: put, seen: await lookAtBegun(git, put, disk) }));

export const seenByGit = { standing, begun } as const;
