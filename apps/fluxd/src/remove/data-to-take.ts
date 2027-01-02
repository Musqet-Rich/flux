import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { asideFolders } from '../aside/aside-folders.ts';
import { whatStays } from '../aside/what-stays.ts';
import { dataFolder } from '../data-folder.ts';
import { boxContents } from './box-contents.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import { lookAtWorktrees, type WorktreesLooked } from './look-at-worktrees.ts';
import { takeEmpty } from './take-empty.ts';
import type { ToRemove } from './to-remove.ts';

export interface DataToTake extends WorktreesLooked {
  readonly data: string;
  // The boxes that were set aside from it.
  readonly aside: readonly string[];
  // Folders for such boxes with nothing of one in them any more.
  readonly emptied: readonly string[];
  // The ids of all of these boxes, as far as their keys say them.
  readonly ids: readonly string[];
  // What is not fluxd's, or a link, and stays.
  readonly foreign: readonly string[];
  // Where another disk is mounted in what goes. It is not gone into, and stays.
  readonly disks: readonly string[];
  // The folder of the shared files, if something is in it. It stays.
  readonly files: string | undefined;
  // A link by which the data folder is found, and that leads nowhere afterwards.
  readonly link: string | undefined;
}

const linkTo = (
  { env, home }: Pick<ToRemove, 'env' | 'home'>,
  { data, service }: ReadyToRemove,
): string | undefined =>
  [env, ...(service?.settings === undefined ? [] : [service.settings.env])]
    .map((one) => dataFolder(one, home))
    .find(
      (path) =>
        lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true &&
        realpathSync.native(path) === data,
    );

// All that `--with-data` takes and leaves, for the person to read before they are asked. Changes nothing.
export const dataToTake = async (at: ToRemove, ready: ReadyToRemove): Promise<DataToTake> => {
  const { data, box } = ready;
  const files = join(data, 'files');
  const emptied = asideFolders.emptied(data);
  const worktrees = await lookAtWorktrees.look(at, data);
  const hasFiles = takeEmpty.namesIn(files)?.some((name) => !whatStays.isOfTheSystem(name));
  const contents = [
    boxContents(data, true),
    ...[...box.asideBoxes, ...emptied].map((folder) => boxContents(folder, false)),
  ];
  return {
    data,
    aside: box.asideBoxes,
    emptied,
    ids: [...box.boxes],
    going: worktrees.going,
    begun: worktrees.begun,
    half: worktrees.half,
    staying: worktrees.staying,
    foreign: [
      ...contents.flatMap(({ foreign }) => foreign),
      // Folders that only have the name of one that a box was set aside in.
      ...box.aside.filter((folder) => !box.asideBoxes.includes(folder)),
      ...worktrees.foreign,
    ],
    disks: contents.flatMap(({ disks }) => disks),
    files: hasFiles === true ? files : undefined,
    link: linkTo(at, ready),
  };
};
