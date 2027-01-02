import { lstatSync, readdirSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { deleteTree } from './delete-tree.ts';
import { disks } from './disks.ts';

// Nothing if it is no folder. A link to one is none.
const namesIn = (folder: string): string[] | undefined =>
  lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() === true
    ? readdirSync(folder)
    : undefined;

// Deletes a folder if nothing is in it. Of our own folders, what a system put there keeps none of them. One
// that a disk is mounted at stays, with what the system has on that disk.
const take = (folder: string, isOwn: boolean): void => {
  const names = namesIn(folder);
  if (names === undefined || disks.isMount(folder)) return;
  if (isOwn && names.every((name) => whatStays.isOfTheSystem(name))) {
    for (const name of names) deleteTree(join(folder, name), disks.of(folder));
  }
  if ((namesIn(folder) ?? []).length === 0) rmdirSync(folder);
};

// Whether this is where a disk is mounted, with nothing of a person on it.
const isEmptyMount = (folder: string): boolean =>
  namesIn(folder)?.every((name) => whatStays.isOfTheSystem(name)) === true && disks.isMount(folder);

export const takeEmpty = { take, namesIn, isEmptyMount } as const;
