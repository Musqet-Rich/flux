import { realpathSync, statSync } from 'node:fs';

import { errorCode } from '../error-code.ts';
import { isOfAnotherUser } from '../is-of-another-user.ts';
import { CommandFailedError } from './command-failed-error.ts';

const real = (folder: string): string => {
  try {
    return realpathSync.native(folder);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return folder;
    throw new CommandFailedError(
      `the data folder ${folder} cannot be used: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};

// The real path of the data folder, for a command. Whoever else can write in there could answer in
// the place of fluxd, and show a link to a box of their own.
export const ownFolder = (folder: string): string => {
  const path = real(folder);
  const found = statSync(path, { throwIfNoEntry: false });
  if (found === undefined) return path;
  if (isOfAnotherUser(found)) {
    throw new CommandFailedError(
      `the data folder ${folder} belongs to another user of this machine. Set FLUXD_DATA to one of your own.`,
    );
  }
  if ((found.mode & 0o077) !== 0) {
    throw new CommandFailedError(
      `the data folder ${folder} is open to other users of this machine. \`fluxd\` closes it when it starts there.`,
    );
  }
  return path;
};
