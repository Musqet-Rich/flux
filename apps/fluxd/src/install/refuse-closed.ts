import { accessSync, constants, lstatSync } from 'node:fs';
import { join } from 'node:path';

import { StartError } from '../start-error.ts';
import { isThere } from './is-there.ts';
import type { Places } from './places-in.ts';
import { quoted } from './quoted.ts';

const { R_OK, W_OK, X_OK } = constants;

const refuse = (path: string, mode: number): void => {
  if (!isThere(path)) return;
  try {
    accessSync(path, mode);
  } catch {
    throw new StartError(
      `${path} is closed to you. Nothing was changed. To open it: chmod u+rwX ${quoted(path)}`,
    );
  }
};

const isFolder = (path: string): boolean =>
  lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

// Names what has no rights for this user any more. Nothing in a closed folder can be looked at, so the outer
// one comes first. What stands in the place of a folder and is none is for `refuseOtherFiles` to name.
export const refuseClosed = ({ inForce, versions }: Places, version: string): void => {
  refuse(inForce, R_OK);
  for (const folder of [versions, join(versions, version)]) {
    if (isFolder(folder)) refuse(folder, R_OK | W_OK | X_OK);
  }
};
