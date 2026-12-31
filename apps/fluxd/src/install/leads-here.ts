import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { Places } from './places-in.ts';

// The same file, whichever way the home folder is written. It need not be there itself.
const isSame = (one: string, other: string): boolean => {
  if (one === other) return true;
  try {
    const [a, b] = [one, other].map((path) =>
      join(realpathSync.native(dirname(path)), basename(path)),
    );
    return a === b;
  } catch {
    return false;
  }
};

// Whether the command is the link that an installation makes.
export const leadsHere = ({ link, starter }: Places): boolean => {
  const found = lstatSync(link, { throwIfNoEntry: false });
  return found?.isSymbolicLink() === true && isSame(readlinkSync(link), starter);
};
