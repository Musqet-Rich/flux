import type { OwnWorktrees } from '../repos/own-worktrees.ts';
import { StartError } from '../start-error.ts';
import { halfMade } from './half-made.ts';
import { type SeenAt, seenByGit } from './seen-by-git.ts';
import type { ToRemove } from './to-remove.ts';
import { visible } from './visible.ts';
import { withEach } from './with-each.ts';
import { withGit } from './with-git.ts';

// Looks at each worktree in the folder for them, those whose removal had begun by themselves. Changes nothing.
export const lookInGit = (
  { env, print }: Pick<ToRemove, 'env' | 'print'>,
  places: OwnWorktrees,
): Promise<Record<'standing' | 'begun' | 'half', SeenAt[]>> =>
  withGit(env, places, async (its) => {
    const all = await places.all();
    const left = places.left();
    const half = halfMade.all(places);
    if (all.length + places.notes.all().length + left.length + half.length === 0) {
      return { standing: [], begun: [], half: [] };
    }
    if ((await its.git.run('/', ['--version'])).how !== 'done') {
      throw new StartError(
        `git does not work here, so nobody can say whether work in ${visible(places.top)} is nowhere else. Nothing was changed.`,
      );
    }
    if (all.length > 0) print(`Looking for unsaved work in ${visible(places.top)} …\n`);
    return {
      standing: await withEach(all, async (one) => [await seenByGit.standing(its, one)]),
      begun: await withEach(left, async ({ put }) => [
        await seenByGit.begun(its.git, put, its.disk),
      ]),
      half: await withEach(half, async (folder) => [await halfMade.look(its, folder)]),
    };
  });
