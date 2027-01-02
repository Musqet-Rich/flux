import { join } from 'node:path';

import { syncFolder } from '../sync-folder.ts';
import { boxContents } from './box-contents.ts';
import { deleteTree } from './delete-tree.ts';
import { disks } from './disks.ts';
import { takeEmpty } from './take-empty.ts';

// The member list goes first: without it no fluxd starts on what is left. The key goes last, so that what is
// left is known as a box until then, and the same command goes on with it. Then the lock, which whoever calls
// this has.
const turnOf = (name: string): number => {
  if (name.startsWith('members.db')) return 0;
  if (name === 'key') return 2;
  return name.startsWith('fluxd.lock') ? 3 : 1;
};

// Deletes the box in this folder, and the folder if nothing else is in it. Goes by names that are right in
// there, follows no link, and leaves another disk in it as it is.
export const eraseBox = (folder: string, isData: boolean): void => {
  const { own } = boxContents(folder, isData);
  const turns = Map.groupBy(own, turnOf);
  for (const turn of [0, 1, 2, 3]) {
    const names = turns.get(turn) ?? [];
    for (const name of names) deleteTree(join(folder, name), disks.of(folder));
    if (names.length > 0) syncFolder(folder);
  }
  takeEmpty.take(folder, true);
};
