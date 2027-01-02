import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { type OwnWorktrees, ownWorktrees } from '../repos/own-worktrees.ts';
import { disks } from './disks.ts';
import { lookInGit } from './look-in-git.ts';
import type { SeenAt } from './seen-by-git.ts';
import type { MayGo } from './seen-in.ts';
import { type StaysThere, staysThere } from './stays-there.ts';
import { takeEmpty } from './take-empty.ts';
import type { ToRemove } from './to-remove.ts';

export interface Going extends MayGo {
  readonly folder: string;
}

export interface WorktreesLooked {
  // Those that may go, with what goes with them and is not in git.
  readonly going: readonly Going[];
  // Those whose removal had begun before, and that may go too.
  readonly begun: readonly Going[];
  // The folders of those that a fluxd was making when it ended, and that may go too.
  readonly half: readonly string[];
  // Those of all these that stay, and why.
  readonly staying: readonly StaysThere[];
  // What else is in their folder.
  readonly foreign: readonly string[];
}

// What else is in the folder of the worktrees.
const othersBeside = ({ top, notes }: OwnWorktrees, ours: readonly SeenAt[]): string[] =>
  (takeEmpty.namesIn(top) ?? [])
    .filter((name) => !notes.isNote(name) && !whatStays.isOfTheSystem(name))
    .map((name) => join(top, name))
    .filter((path) => !ours.some(({ folder }) => folder === path));

const going = (all: readonly SeenAt[]): Going[] =>
  all.flatMap(({ folder, seen }) => ('why' in seen ? [] : [{ folder, ...seen }]));

// Whether the worktrees are in the data folder itself: a link to them, or a disk of their own, is not gone into.
const areIn = (data: string, top: string): boolean =>
  takeEmpty.namesIn(top) !== undefined && disks.of(top) === disks.of(data);

// What is in the folder of the worktrees of a data folder. Changes nothing. Behind a link or on a disk of its
// own it is not in the data folder, so nothing of it is looked at or touched.
const look = async (
  at: Pick<ToRemove, 'env' | 'print'>,
  data: string,
): Promise<WorktreesLooked> => {
  const places = ownWorktrees(data);
  if (!areIn(data, places.top)) return { going: [], begun: [], half: [], staying: [], foreign: [] };
  const { standing, begun, half } = await lookInGit(at, places);
  const all = [...standing, ...begun, ...half];
  return {
    going: going(standing),
    begun: going(begun),
    half: going(half).map(({ folder }) => folder),
    staying: staysThere(all),
    foreign: othersBeside(places, all),
  };
};

export const lookAtWorktrees = { look, areIn } as const;
