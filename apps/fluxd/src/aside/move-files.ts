import { lstatSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { syncFolder } from '../sync-folder.ts';
import { NotMovedError } from './not-moved-error.ts';
import { whatStays } from './what-stays.ts';

// Also of a link that leads nowhere.
const isThere = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

// The folder that a box is to go to, unless a move that was cut off has made it.
const makeFolder = (path: string): void => {
  if (isThere(path)) return;
  mkdirSync(path, { mode: 0o700 });
  syncFolder(dirname(path));
};

// All of a box, from one folder into another on the same disk.
const moveAll = (from: string, to: string): void => {
  // The key comes last, so where it is, all of its box is.
  const names = whatStays
    .ofBox(from)
    .toSorted((one, other) => Number(one === 'key') - Number(other === 'key'));
  for (const name of names) {
    // Whoever wrote one there in between, neither of the two is to be lost.
    if (isThere(join(to, name))) throw new NotMovedError(join(from, name), join(to, name));
    renameSync(join(from, name), join(to, name));
  }
  // Where they are now first: should the machine stop, a file is rather in both than in none.
  syncFolder(to);
  syncFolder(from);
};

// The folder that a box was in.
const removeEmpty = (path: string): void => {
  try {
    rmdirSync(path);
  } catch (error) {
    // Somebody has put something else there, and that is theirs.
    if (!['ENOTEMPTY', 'EEXIST'].includes(errorCode(error) ?? '')) throw error;
  }
  syncFolder(dirname(path));
};

export const moveFiles: {
  isThere: typeof isThere;
  makeFolder: typeof makeFolder;
  all: typeof moveAll;
  removeEmpty: typeof removeEmpty;
} = { isThere, makeFolder, all: moveAll, removeEmpty };
