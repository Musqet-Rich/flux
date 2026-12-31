import { lstatSync, realpathSync, type Stats } from 'node:fs';
import { dirname } from 'node:path';

import { isOfAnotherUser } from '../is-of-another-user.ts';
import { StartError } from '../start-error.ts';
import { isOnlyOurs } from '../update/is-only-ours.ts';
import type { Places } from './places-in.ts';
import { quoted } from './quoted.ts';

const above = (folder: string): string[] =>
  dirname(folder) === folder ? [] : [dirname(folder), ...above(dirname(folder))];

// In a folder with this mark, such as /tmp, nobody can move or replace what is of somebody else.
const sticky = 0o1000;

// Of root or of this user, and nobody else can put another folder in the place of one in it.
const isSafeAbove = (found: Stats): boolean =>
  (found.uid === 0 || !isOfAnotherUser(found)) &&
  ((found.mode & 0o022) === 0 || (found.mode & sticky) !== 0);

const why = 'Whoever can write there could put another program in the place of fluxd.';

const refuse = (folder: string, found: Stats): void => {
  if (found.isSymbolicLink()) {
    throw new StartError(
      `${folder} is a link, and fluxd is installed only into a folder. Nothing was changed.`,
    );
  }
  if (!found.isDirectory()) {
    throw new StartError(`${folder} is there already and is no folder. Nothing was changed.`);
  }
  if (isOfAnotherUser(found)) {
    throw new StartError(`${folder} belongs to another user. ${why} Nothing was changed.`);
  }
  if (!isOnlyOurs(found)) {
    throw new StartError(
      `Others can write in ${folder}. ${why} Nothing was changed. To close it: chmod go-w ${quoted(folder)}`,
    );
  }
};

// Refuses if somebody else could change what is put into these places, or if one is not what it seems.
export const checkFolders = (home: string, { folders }: Places): void => {
  const real = realpathSync.native(home);
  for (const folder of above(real)) {
    if (!isSafeAbove(lstatSync(folder))) {
      throw new StartError(
        `Others can write in ${folder}, which your home folder is in. ${why} Nothing was changed.`,
      );
    }
  }
  for (const folder of [real, ...folders]) {
    const found = lstatSync(folder, { throwIfNoEntry: false });
    if (found !== undefined) refuse(folder, found);
  }
};
