import { readdirSync, symlinkSync } from 'node:fs';

import { syncFolder } from '../sync-folder.ts';
import { clearVersions } from '../update/clear-versions.ts';
import { starterOf } from './starter-of.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { copyVersion } from './copy-version.ts';
import { isThere } from './is-there.ts';
import { makeFolder } from './make-folder.ts';
import { putInForce } from './put-in-force.ts';
import { putStarter } from './put-starter.ts';

// For who has the lock, once the list is there. `in-force` comes last: until that is there nothing is
// installed, and the same again finishes it. Where a version is in force already, that one or this one
// starts all the while.
export const fillProgram = async (order: ToPlaceProgram): Promise<void> => {
  const { places, release } = order;
  makeFolder(places.versions);
  makeFolder(places.bin);
  // Only what one that was cut off left half written.
  await clearVersions(places.versions, new Set(readdirSync(places.versions)));
  copyVersion(order);
  putStarter(places, starterOf(order));
  if (!isThere(places.link)) symlinkSync(places.starter, places.link);
  syncFolder(places.bin);
  putInForce(places, release.manifest, order.keys);
};
