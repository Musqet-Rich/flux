import { lstatSync, readFileSync } from 'node:fs';

import { isPlaced } from '../update/is-placed.ts';
import { isThere } from './is-there.ts';
import { notFromHere } from './not-from-here.ts';
import { starterOf } from './starter-of.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { versionIn } from './version-in.ts';

const isSameFile = (path: string, bytes: Buffer): boolean =>
  lstatSync(path).isFile() && readFileSync(path).equals(bytes);

// What an installation that was cut off has left is of this very release, or it is named and stays.
export const refuseOtherRelease = (order: ToPlaceProgram): void => {
  const { places, release, keys } = order;
  const version = versionIn(order);
  if (isThere(version) && !isPlaced(version, release, keys)) throw notFromHere(version);
  if (isThere(places.starter) && !isSameFile(places.starter, starterOf(order))) {
    throw notFromHere(places.starter);
  }
};
