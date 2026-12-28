import type { BigIntStats } from 'node:fs';
import { chmodSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { dataFolder } from './data-folder.ts';
import { errorCode } from './error-code.ts';
import { isOfAnotherUser } from './is-of-another-user.ts';
import { isOurFolder } from './is-our-folder.ts';
import { StartError } from './start-error.ts';
import { V2FolderError } from './v2-folder-error.ts';

const look = (path: string): BigIntStats | undefined =>
  statSync(path, { bigint: true, throwIfNoEntry: false });

// The real path, also of a folder whose last parts are not there yet.
const realPath = (path: string): string =>
  look(path) === undefined && dirname(path) !== path
    ? join(realPath(dirname(path)), basename(path))
    : realpathSync.native(path);

const refuseAnotherUsers = (path: string): void => {
  const found = statSync(path, { throwIfNoEntry: false });
  if (found === undefined || !isOfAnotherUser(found)) return;
  throw new StartError(
    `${path} belongs to another user of this machine. Set FLUXD_DATA to a folder of your own.`,
  );
};

// By the folders themselves and not by their names, so a link or another case hides nothing.
const isIn = (path: string, folder: BigIntStats): boolean => {
  const here = look(path);
  if (here?.ino === folder.ino && here.dev === folder.dev) return true;
  return dirname(path) !== path && isIn(dirname(path), folder);
};

const refuseV2 = (path: string, env: NodeJS.ProcessEnv, home: string): void => {
  // Where V2 keeps its data, and what it reads to find it elsewhere.
  for (const v2 of [join(home, '.flux'), env['FLUX_DATA_DIR'] ?? '']) {
    const folder = v2 === '' ? undefined : look(resolve(v2));
    if (folder !== undefined && isIn(path, folder)) throw new V2FolderError(path);
  }
};

// A folder with other things in it is somebody else's, such as a home folder given by mistake, or
// it is ours and has lost what says who this box is. Neither is a place to begin as a new box.
const refuseOthers = (path: string): void => {
  if (isOurFolder(path)) return;
  throw new StartError(
    `${path} has other files in it, but no key and no member list of a box. If it is this box's data folder, put both back from a backup. If not, set FLUXD_DATA to an empty folder.`,
  );
};

const modeOf = (path: string): number => statSync(path, { throwIfNoEntry: false })?.mode ?? 0;
const isOpen = (path: string): boolean => modeOf(path) % 0o100 !== 0;

const closeToOthers = (path: string): void => {
  const key = join(path, 'key');
  if (isOpen(key)) chmodSync(key, 0o600);
  if (isOpen(path)) chmodSync(path, 0o700);
  // Some disks, such as a memory stick, take any mode and keep none.
  if (isOpen(path)) {
    throw new StartError(
      `${path} cannot be closed to other users of this machine; choose another disk`,
    );
  }
};

// It takes both: the right to go through the folder, and the right to read the key. Which of the two
// groups somebody is in is not looked at.
const canOthersReadKey = (folder: string): boolean =>
  (modeOf(folder) & 0o011) !== 0 && (modeOf(join(folder, 'key')) & 0o044) !== 0;

// Closing it does not undo that somebody may have the key.
const warnOfOpen = (path: string, warn: (sentence: string) => void): void => {
  if (!canOthersReadKey(path)) return;
  warn(
    `the key in ${path} could be read by other users of this machine and is closed to them now; if one of them may have copied the key, remove this box and add it again as a new one.`,
  );
};

// Makes the data folder if it is not there, for this user only, and gives its real path. Nothing is
// made or changed before it is sure that the folder is not V2's and nobody else's.
export const openDataFolder = (
  env: NodeJS.ProcessEnv,
  home: string = homedir(),
  warn: (sentence: string) => void = () => {},
): string => {
  const asked = dataFolder(env, home);
  try {
    const path = realPath(asked);
    refuseV2(path, env, home);
    refuseAnotherUsers(path);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    refuseOthers(path);
    warnOfOpen(path, warn);
    closeToOthers(path);
    return path;
  } catch (error) {
    if (error instanceof StartError) throw error;
    throw new StartError(
      `the data folder ${asked} cannot be used: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};
