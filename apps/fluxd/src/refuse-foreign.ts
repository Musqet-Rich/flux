import { statSync } from 'node:fs';

import { installedMark } from './installed-mark.ts';
import { isOfAnotherUser } from './is-of-another-user.ts';
import { StartError } from './start-error.ts';

// A folder that another user has, or another fluxd than this kind.
export const refuseForeign = (path: string): void => {
  const found = statSync(path, { throwIfNoEntry: false });
  if (found === undefined) return;
  if (isOfAnotherUser(found)) {
    throw new StartError(
      `${path} belongs to another user of this machine. Set FLUXD_DATA to a folder of your own.`,
    );
  }
  installedMark.refuse(path);
};
