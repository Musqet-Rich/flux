import { chmodSync, readdirSync, symlinkSync } from 'node:fs';

import { writeWhole } from '../aside/write-whole.ts';
import { inForce } from '../service/in-force.ts';
import { syncFolder } from '../sync-folder.ts';
import { clearVersions } from '../update/clear-versions.ts';
import { starterOf } from './starter-of.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { copyVersion } from './copy-version.ts';
import { isThere } from './is-there.ts';
import { makeFolder } from './make-folder.ts';

// For who has the lock, once the list is there. `in-force` comes last: until that is there nothing is
// installed, and the same again finishes it.
export const fillProgram = async (order: ToPlaceProgram): Promise<void> => {
  const { places, release } = order;
  makeFolder(places.versions);
  makeFolder(places.bin);
  // Only what one that was cut off left half written.
  await clearVersions(places.versions, new Set(readdirSync(places.versions)));
  copyVersion(order);
  if (!isThere(places.starter)) writeWhole(places.starter, starterOf(order).toString());
  chmodSync(places.starter, 0o700);
  if (!isThere(places.link)) symlinkSync(places.starter, places.link);
  syncFolder(places.bin);
  const { version, node } = release.manifest;
  writeWhole(places.inForce, inForce.change('', { current: { version, node }, highest: version }));
};
