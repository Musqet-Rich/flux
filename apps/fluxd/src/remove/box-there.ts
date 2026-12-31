import { ids } from '@flux/protocol';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { asideFolders } from '../aside/aside-folders.ts';
import { moveMark } from '../aside/move-mark.ts';
import { whatStays } from '../aside/what-stays.ts';
import { isOurFolder } from '../is-our-folder.ts';

export interface BoxThere {
  // Whether the data folder is there, such as on a disk that may be out, and whether it is one of fluxd's.
  readonly isThere: boolean;
  readonly isOurs: boolean;
  readonly hasBox: boolean;
  // A move of a box out of it or into it was cut off, so a box can be in parts. No installer goes on with it.
  readonly isMoving: boolean;
  // The folder of the worktrees, if it is there.
  readonly worktrees: string | undefined;
  // The folders of the boxes that were set aside from it.
  readonly aside: readonly string[];
  // The ids of all of these boxes, as far as their keys say them. Their agents are ended.
  readonly boxes: ReadonlySet<string>;
}

// Says nothing of what else is in the file, in an error either.
const idIn = (folder: string): string[] => {
  try {
    const data: unknown = JSON.parse(readFileSync(join(folder, 'key'), 'utf8'));
    const id = typeof data === 'object' && data !== null && 'id' in data ? data.id : undefined;
    return ids.isMember(id) ? [id] : [];
  } catch {
    return [];
  }
};

// What fluxd has there, or what may be of a box that has lost its key and its list.
const worktreesIn = (data: string, isOurs: boolean): string | undefined => {
  const path = join(data, 'worktrees');
  if (statSync(path, { throwIfNoEntry: false })?.isDirectory() !== true) return undefined;
  return isOurs || readdirSync(path).length > 0 ? path : undefined;
};

// Those that were set aside from this data folder. Beside a folder that is not known as fluxd's, a name alone
// says little, so there has to be a key.
const asideFrom = (data: string, isKnown: boolean): string[] => {
  if (!existsSync(dirname(data))) return [];
  const all = asideFolders.all(data).map(({ path }) => path);
  return isKnown ? all : all.filter((path) => idIn(path).length > 0);
};

// A person may have something of that name too, so by itself it has to say what fluxd writes there.
const isMark = (data: string): boolean => {
  try {
    return moveMark.read(data) !== undefined;
  } catch {
    return false;
  }
};

// What is in a data folder and beside it. Changes nothing. Throws what the system says if it cannot look.
export const boxThere = (data: string): BoxThere => {
  const isThere = existsSync(data);
  const isOurs = isThere && (isMark(data) || isOurFolder(data));
  const isMoving = isOurs && moveMark.isThere(data);
  const aside = asideFrom(data, isOurs || !isThere);
  return {
    isThere,
    isOurs,
    hasBox: isOurs && whatStays.hasBox(data),
    isMoving,
    worktrees: worktreesIn(data, isOurs),
    aside,
    boxes: new Set([...(isOurs ? [data] : []), ...aside].flatMap((one) => idIn(one))),
  };
};
