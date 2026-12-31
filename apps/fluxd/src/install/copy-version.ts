import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { StartError } from '../start-error.ts';
import { syncFolder } from '../sync-folder.ts';
import { isPlaced } from '../update/is-placed.ts';
import { writeNew } from '../update/write-new.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { versionIn } from './version-in.ts';
import { isThere } from './is-there.ts';

// Puts the version that was loaded and checked under its name, whole or not at all. One that is there was
// looked at by `canPlace`.
export const copyVersion = (order: ToPlaceProgram): void => {
  const { places, release, loaded, keys } = order;
  const version = versionIn(order);
  if (isThere(version)) return;
  const folder = mkdtempSync(join(places.versions, '.new-'));
  try {
    const names = release.manifest.files.map(({ name }) => name);
    for (const name of [...names, 'manifest.json', 'manifest.json.sig']) {
      writeNew(folder, name, readFileSync(join(loaded, name)));
    }
    syncFolder(folder);
    // What counts is what this disk gives back.
    if (!isPlaced(folder, release, keys)) {
      throw new StartError(
        'The disk did not give back what was written to it, so fluxd is not installed.',
      );
    }
    renameSync(folder, version);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  syncFolder(places.versions);
};
