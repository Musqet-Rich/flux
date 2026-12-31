import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { releaseFiles } from '../release/release-files.ts';
import { isThere } from './is-there.ts';
import { notFromHere } from './not-from-here.ts';

const names = new Set([...releaseFiles.made, 'manifest.json', 'manifest.json.sig']);

// Each file of a version is replaced by a rename, which can be done to a file and to a link, but nothing
// that a release does not have is touched.
export const refuseOtherFiles = (folder: string): void => {
  if (!isThere(folder)) return;
  if (!lstatSync(folder).isDirectory()) throw notFromHere(folder);
  for (const name of readdirSync(folder).filter((one) => !whatStays.isOfTheSystem(one))) {
    const path = join(folder, name);
    if (!names.has(name) || lstatSync(path).isDirectory()) throw notFromHere(path);
  }
};
