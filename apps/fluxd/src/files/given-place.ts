import type { BigIntStats } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';

import type { Git } from '../repos/open-git.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';
import { mustBeShown } from './must-be-shown.ts';
import type { SharedFolder } from './shared-folder.ts';
import { whyNotGiven as why } from './why-not-given.ts';

export interface TakingFrom {
  readonly git: Git;
  // The folder of the session.
  readonly where: SessionFolder;
  readonly shared: SharedFolder;
  // Where agents put what is for the moment.
  readonly temps: readonly string[];
  // How long git may take, in milliseconds.
  readonly within: number;
  // Whether anybody still waits for it.
  readonly isWanted?: (() => boolean) | undefined;
}

const isIn = (path: string, folder: string): boolean => path.startsWith(folder + sep);

const realOf = (path: string): Promise<string | null> => realpath(path).catch(() => null);

export interface Place {
  readonly where: SessionFolder;
  // The way from there to the file.
  readonly named: string;
}

// By its real path. The key of this box and its log are in the data folder of fluxd, which can be
// inside the folder of a session. In there are the worktrees and the shared folder, and nothing else of
// it is given.
const placeOf = async ({ where, shared, temps }: TakingFrom, real: string): Promise<Place> => {
  const [own, data, ...others] = await Promise.all(
    [where.folder, where.data, ...temps].map((one) => realOf(one)),
  );
  const isOf = (place: string | null | undefined): place is string =>
    typeof place === 'string' && isIn(real, place);
  const all = typeof data === 'string' ? join(data, basename(shared.path)) : undefined;
  if (isOf(all)) {
    const inShared = { ...where, folder: shared.path, isOwn: false, isShared: true } as const;
    return { where: inShared, named: relative(all, real) };
  }
  if (isOf(own) && (where.isOwn || !isOf(data))) return { where, named: relative(own, real) };
  if (isOf(data)) throw why.kept();
  const temp = others.find((place) => isOf(place));
  if (!isOf(temp)) throw why.outside();
  return { where: { ...where, folder: temp, isOwn: false }, named: relative(temp, real) };
};

// What an app is not shown in a folder is not sent from it either (3-security).
const mustBeSeen = async ({ git, within }: TakingFrom, { where, named }: Place): Promise<void> => {
  try {
    const found = await inFolder.locate(where, named);
    // A repo in there may ignore it, and then the app could not have it.
    if (where.isShared && found.inRepo)
      await mustBeShown(git, where.folder, found, Date.now() + within);
  } catch (error) {
    throw error instanceof RepoError && error.code === 'not_found' ? why.hidden() : error;
  }
};

// A folder above it may have become a link since.
const mustStillBe = async ({ where, named }: Place, stats: BigIntStats): Promise<void> => {
  try {
    await inFolder.mustStillBe(where, named, stats);
  } catch (error) {
    throw error instanceof RepoError ? why.changed() : error;
  }
};

// Where a file is that an agent gives the person, and whether it may be given from there.
export const givenPlace: {
  of: typeof placeOf;
  mustBeSeen: typeof mustBeSeen;
  mustStillBe: typeof mustStillBe;
} = { of: placeOf, mustBeSeen, mustStillBe };
