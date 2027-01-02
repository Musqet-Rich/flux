import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { inForce, type InForce } from '../service/in-force.ts';
import { checkFolders } from './check-folders.ts';
import { isThere } from './is-there.ts';
import type { Places } from './places-in.ts';
import { refuseClosed } from './refuse-closed.ts';
import { refuseForeignPaths } from './refuse-foreign-paths.ts';
import { refuseOld } from './refuse-old.ts';
import { refuseOtherFiles } from './refuse-other-files.ts';

export interface ToMend {
  readonly home: string;
  readonly places: Places;
  readonly version: string;
}

// Looks whether this version can be put into the place of a fluxd that an installer put there, by its
// list, and changes nothing. What is damaged is no hindrance, and what is not ours is named.
// Gives what `in-force` says, if there is one.
export const canMend = ({ home, places, version }: ToMend): InForce | undefined => {
  const { folders, versions, inForce: file } = places;
  checkFolders(home, { ...places, folders: [...folders, versions] });
  refuseForeignPaths(places);
  for (const path of [file, versions, join(versions, version)]) refuseClosed(path);
  const had = isThere(file) ? inForce.read(readFileSync(file, 'utf8')) : undefined;
  if (had !== undefined) refuseOld(version, had);
  refuseOtherFiles(join(versions, version));
  return had;
};
