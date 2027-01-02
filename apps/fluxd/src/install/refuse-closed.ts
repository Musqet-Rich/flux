import { accessSync, constants, lstatSync } from 'node:fs';

import { StartError } from '../start-error.ts';
import { quoted } from './quoted.ts';

const { R_OK, W_OK, X_OK } = constants;

// Names a folder or a file that has no rights for this user any more. Nothing in a closed folder can be
// looked at, so ask of the outer one first. What is neither of the two is for others to name.
export const refuseClosed = (path: string): void => {
  const found = lstatSync(path, { throwIfNoEntry: false });
  if (found === undefined || !(found.isDirectory() || found.isFile())) return;
  try {
    accessSync(path, found.isDirectory() ? R_OK | W_OK | X_OK : R_OK);
  } catch {
    throw new StartError(
      `${path} is closed to you. Nothing was changed. To open it: chmod u+rwX ${quoted(path)}`,
    );
  }
};
