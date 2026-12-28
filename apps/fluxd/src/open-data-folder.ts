import type { BigIntStats } from 'node:fs';
import { chmodSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { dataFolder } from './data-folder.ts';
import { errorCode } from './error-code.ts';
import { StartError } from './start-error.ts';
import { V2FolderError } from './v2-folder-error.ts';

const look = (path: string): BigIntStats | undefined =>
  statSync(path, { bigint: true, throwIfNoEntry: false });

// The real path, also of a folder whose last parts are not there yet.
const realPath = (path: string): string =>
  look(path) === undefined && dirname(path) !== path
    ? join(realPath(dirname(path)), basename(path))
    : realpathSync.native(path);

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

const ours = new Set(['key', 'key.new', 'members.db']);

// A folder with other things in it is somebody else's, such as a home folder given by mistake, or
// it is ours and has lost what says who this box is. Neither is a place to begin as a new box.
const refuseOthers = (path: string): void => {
  const names = readdirSync(path).filter((name) => !name.startsWith('.') && name !== 'fluxd.lock');
  if (names.length === 0 || names.some((name) => ours.has(name))) return;
  throw new StartError(
    `${path} has other files in it, but no key and no member list of a box. If it is this box's data folder, put both back from a backup. If not, set FLUXD_DATA to an empty folder.`,
  );
};

const closeToOthers = (path: string): void => {
  const isOpen = (): boolean => statSync(path).mode % 0o100 !== 0;
  if (isOpen()) chmodSync(path, 0o700);
  // Some disks, such as a memory stick, take any mode and keep none.
  if (isOpen()) {
    throw new StartError(
      `${path} cannot be closed to other users of this machine; choose another disk`,
    );
  }
};

// Makes the data folder if it is not there, for this user only, and gives its real path. Nothing is
// made or changed before it is sure that the folder is not V2's.
export const openDataFolder = (env: NodeJS.ProcessEnv, home: string = homedir()): string => {
  const asked = dataFolder(env, home);
  try {
    const path = realPath(asked);
    refuseV2(path, env, home);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    refuseOthers(path);
    closeToOthers(path);
    return path;
  } catch (error) {
    if (error instanceof StartError) throw error;
    throw new StartError(
      `the data folder ${asked} cannot be used: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};
