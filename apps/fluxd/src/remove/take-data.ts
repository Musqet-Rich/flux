import { join } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { isThere } from '../install/is-there.ts';
import { type BoxContents, boxContents } from './box-contents.ts';
import type { DataToTake } from './data-to-take.ts';
import { eraseBox } from './erase-box.ts';
import { takeEmpty } from './take-empty.ts';
import { takeWorktrees } from './take-worktrees.ts';
import type { ToRemove } from './to-remove.ts';
import { worktreesText } from './worktrees-text.ts';

export interface DataTaken {
  readonly plan: DataToTake;
  // Whether git knows of all worktrees that are gone.
  readonly isTold: boolean;
  // Whether the data folder is still there, with what stays in it.
  readonly isThere: boolean;
  // What is not fluxd's, or a link.
  readonly foreign: readonly string[];
  // Where another disk is mounted in what has gone.
  readonly disks: readonly string[];
  // The folders of boxes that are mounts themselves, with nothing in them any more.
  readonly mounts: readonly string[];
}

const leftIn = (folder: string, isData: boolean): Omit<BoxContents, 'own'> =>
  takeEmpty.namesIn(folder) === undefined
    ? { foreign: [], disks: [] }
    : boxContents(folder, isData);

// Deletes what the person has agreed to (`data-to-take.ts`): the worktrees, the boxes that were set aside, and
// the box itself last. Whatever it is cut off in, the same command goes on with the rest. Only once neither
// fluxd nor its agents run. What there is to say of the worktrees is said before the box goes: after that nobody could
// say it any more.
export const takeData = async (
  plan: DataToTake,
  { env, print }: Pick<ToRemove, 'env' | 'print'>,
): Promise<DataTaken> => {
  const { data } = plan;
  const aside = [...plan.aside, ...plan.emptied];
  let isTold = true;
  const release = holdFolder(data);
  try {
    await takeWorktrees(data, env, plan, (taken) => {
      isTold = taken.untold.length === 0;
      const lines = worktreesText(taken, join(data, 'worktrees'));
      if (lines.length > 0) print(`${lines.join('\n')}\n`);
    });
    for (const folder of aside) {
      const letGo = holdFolder(folder);
      try {
        eraseBox(folder, false);
      } finally {
        letGo();
      }
    }
    takeEmpty.take(join(data, 'files'), true);
    eraseBox(data, true);
    const left = [leftIn(data, true), ...aside.map((folder) => leftIn(folder, false))];
    const inFolders = left.flatMap(({ foreign }) => foreign);
    const mounts = [data, ...aside].filter((folder) => takeEmpty.isEmptyMount(folder));
    return {
      plan,
      isTold,
      isThere: takeEmpty.namesIn(data) !== undefined && !mounts.includes(data),
      foreign: [
        ...inFolders,
        // Of the worktrees, and what only has the name of a box. Nothing has touched those.
        ...plan.foreign.filter((path) => !inFolders.includes(path) && isThere(path)),
      ],
      disks: left.flatMap(({ disks }) => disks),
      mounts,
    };
  } finally {
    release();
  }
};
