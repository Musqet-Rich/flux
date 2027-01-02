import { diskIn } from './disk-in.ts';
import type { SeenAt } from './seen-by-git.ts';

// A worktree that stays.
export interface StaysThere {
  readonly folder: string;
  readonly why: string;
  // What is said of another disk in it, if there is one or may be, whatever else keeps it.
  readonly disk: string | undefined;
}

// Those of these that may not go.
export const staysThere = (all: readonly SeenAt[]): StaysThere[] =>
  all.flatMap(({ folder, seen }) =>
    'why' in seen ? [{ folder, why: seen.why, disk: diskIn.look(folder) }] : [],
  );
