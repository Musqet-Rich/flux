import { writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { Taken } from '../src/repos/leave-worktree.ts';
import type { Repos } from '../src/repos/open-repos.ts';
import { type GitWorld, gitWorld, personsClone } from './git-world.ts';
import { wanted } from './wanted.ts';

export interface LockWorld extends GitWorld {
  // What others call the repo, and the person's clone of it.
  readonly name: string;
  readonly main: string;
  readonly repos: Repos;
  // The worktree of the session, its branch, and the note beside it.
  readonly folder: string;
  readonly branch: string;
  readonly note: string;
  // What git has on the worktree with this branch: nothing if it knows none, and else its lock, which may
  // be empty.
  readonly lock: () => string | undefined;
  readonly take: () => Promise<Taken>;
  // Puts a file there that git ignores, and one that is staged.
  readonly work: () => void;
}

// A repo with one worktree that fluxd has made for a session.
export const lockWorld = async (): Promise<LockWorld> => {
  const given = await gitWorld();
  const web = given.filled('team/web');
  const { name } = web;
  const main = personsClone(given, web);
  const repos = given.open();
  const { folder, branch } = await repos.worktree(wanted(name));
  return {
    ...given,
    name,
    main,
    repos,
    folder,
    branch,
    note: join(dirname(folder), `.repo-${basename(folder)}`),
    lock: () => {
      const all = given.git(main, 'worktree', 'list', '--porcelain').split('\n\n');
      const its = all.find((one) => one.includes(`\nbranch refs/heads/${branch}`));
      return its === undefined ? undefined : (/^locked ?(.*)$/mu.exec(its)?.[1] ?? '');
    },
    take: async () => {
      const leaving = await repos.leaving({ session: wanted('').session, folder, merged: [] });
      if ('why' in leaving) throw new Error(leaving.why);
      return leaving.take();
    },
    work: () => {
      writeFileSync(join(folder, '.gitignore'), '.env\n');
      writeFileSync(join(folder, '.env'), 'mine');
      given.git(folder, 'add', '.gitignore');
    },
  };
};
