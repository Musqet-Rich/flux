import { lstatSync } from 'node:fs';

import { isOnlyOurs } from '../update/is-only-ours.ts';
import { canMend } from './can-mend.ts';
import { checkFolders } from './check-folders.ts';
import { lookAtTarget } from './look-at-target.ts';
import { refuseOtherRelease } from './refuse-other-release.ts';
import type { Installed } from './what-is-installed.ts';
import { notFromHere } from './not-from-here.ts';
import type { ToPlaceProgram } from './to-place.ts';

// Looks whether it can be put there, and changes nothing. What is there already is of this release, from an
// installation that was cut off, or it stops here and names it.
export const canPlace = (order: ToPlaceProgram): Installed | undefined => {
  const { home, places, release, keys, keepLine } = order;
  const { version: its } = release.manifest;
  if (order.isMend) {
    canMend({ home, places, version: its });
    return undefined;
  }
  checkFolders(home, places);
  const found = lookAtTarget(places, { version: its, keys, keepLine });
  if (found !== undefined) return found;
  const versions = lstatSync(places.versions, { throwIfNoEntry: false });
  if (versions !== undefined && !(versions.isDirectory() && isOnlyOurs(versions))) {
    throw notFromHere(places.versions);
  }
  refuseOtherRelease(order);
  return undefined;
};
