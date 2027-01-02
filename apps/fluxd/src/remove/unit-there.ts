import { lstatSync, readFileSync } from 'node:fs';

import { isSameFile } from '../service/is-same-file.ts';
import { unitFile } from '../service/unit-file.ts';

// Whether the file of a service on Linux is in this home folder, and for which fluxd. It is `other` only if it is
// known to be of another one than that with this starter.
export const unitThere = (
  home: string,
  starter: string | undefined,
): 'none' | 'other' | 'maybe-own' => {
  const file = unitFile.pathIn(home);
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return 'none';
  const its = there.isFile() ? unitFile.read(readFileSync(file, 'utf8')) : undefined;
  const isOther = its !== undefined && starter !== undefined && !isSameFile(its.starter, starter);
  return isOther ? 'other' : 'maybe-own';
};
