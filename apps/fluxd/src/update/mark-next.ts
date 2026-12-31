import { basename, dirname } from 'node:path';

import { lastAwake } from '../away/last-awake.ts';
import { installedProgram } from '../service/installed-program.ts';

// Before a fluxd ends that was told to. If another version is in force by then, as the operator went back or
// put a new one in place, that one starts next, and it is an update that ended this one and no crash.
export const markNext = (
  folder: string,
  file: string = import.meta.filename,
  now: () => number = Date.now,
): void => {
  const next = installedProgram(file)?.inForce.current?.version;
  if (next === undefined || next === basename(dirname(file))) return;
  try {
    const mark = lastAwake(folder);
    // It counts only beside a note that is new, as in `box-updates.ts`.
    mark.write(now());
    mark.markUpdate(next);
  } catch {
    // Such as with a full disk. Then the next one asks, at worst without need.
  }
};
