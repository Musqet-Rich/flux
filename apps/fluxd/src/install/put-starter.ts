import { chmodSync, lstatSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { syncFolder } from '../sync-folder.ts';
import { writeNew } from '../update/write-new.ts';
import { isThere } from './is-there.ts';
import type { Places } from './places-in.ts';

// Puts the starter there in one go, and it can be run from then on. One that differs is replaced, so
// whoever calls this has looked whether it may be.
export const putStarter = ({ versions, starter }: Places, bytes: Buffer): void => {
  if (isThere(starter) && lstatSync(starter).isFile()) {
    // First, as it may be closed to this user too.
    chmodSync(starter, 0o700);
    if (readFileSync(starter).equals(bytes)) return;
  }
  // If it is cut off, the next one clears this away.
  const folder = mkdtempSync(join(versions, '.new-'));
  try {
    writeNew(folder, 'fluxd', bytes);
    chmodSync(join(folder, 'fluxd'), 0o700);
    renameSync(join(folder, 'fluxd'), starter);
    syncFolder(dirname(starter));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
