import { dirname } from 'node:path';

import { disks } from './disks.ts';
import { notRead } from './not-read.ts';
import { treeOf } from './tree-of.ts';

const named = (at: readonly string[]): string | undefined =>
  at.length === 0 ? undefined : `Another disk is in it: ${at.join(', ')}`;

// What is said of this folder if another disk than that of the folder around it is mounted in it or at it, or if
// nobody can say that none is.
const look = (folder: string): string | undefined => {
  try {
    return named(treeOf(folder, disks.of(dirname(folder))).disks);
  } catch (error) {
    const why = notRead(error);
    if (why === undefined) throw error;
    return `Whether another disk is in it could not be found out: ${why}`;
  }
};

export const diskIn = { look, named } as const;
