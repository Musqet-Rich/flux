import { chmodSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { StartError } from '../start-error.ts';
import { syncFolder } from '../sync-folder.ts';
import { isPlaced } from '../update/is-placed.ts';
import { writeNew } from '../update/write-new.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { versionIn } from './version-in.ts';
import { isThere } from './is-there.ts';

const names = ({ release }: ToPlaceProgram): string[] => [
  ...release.manifest.files.map(({ name }) => name),
  'manifest.json',
  'manifest.json.sig',
];

const checkPlaced = (folder: string, { release, keys }: ToPlaceProgram): void => {
  // What counts is what this disk gives back.
  if (isPlaced(folder, release, keys)) return;
  throw new StartError(
    'The disk did not give back what was written to it, so fluxd is not installed.',
  );
};

// One file after the other and each in one go, as this may be the version in force: its program is there
// at every moment.
const replaceFiles = (order: ToPlaceProgram, from: string, version: string): void => {
  chmodSync(version, 0o700);
  for (const name of names(order)) renameSync(join(from, name), join(version, name));
  syncFolder(version);
  checkPlaced(version, order);
  rmSync(from, { recursive: true, force: true });
};

// Puts the version that was loaded and checked under its name, whole or not at all. One that is there was
// looked at by `canPlace`, and only a damaged one is mended.
export const copyVersion = (order: ToPlaceProgram): void => {
  const { places, release, loaded, keys } = order;
  const version = versionIn(order);
  const isOld = isThere(version);
  if (isOld && isPlaced(version, release, keys)) return;
  const folder = mkdtempSync(join(places.versions, '.new-'));
  try {
    for (const name of names(order)) {
      writeNew(folder, name, readFileSync(join(loaded, name)));
    }
    syncFolder(folder);
    checkPlaced(folder, order);
    if (isOld) replaceFiles(order, folder, version);
    else renameSync(folder, version);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  syncFolder(places.versions);
};
