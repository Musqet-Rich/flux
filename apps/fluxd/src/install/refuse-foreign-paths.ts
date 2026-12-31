import { lstatSync } from 'node:fs';

import { isThere } from './is-there.ts';
import { leadsHere } from './leads-here.ts';
import { notFromHere } from './not-from-here.ts';
import type { Places } from './places-in.ts';

// Where an installation has a file there is one or nothing, and the command is a link to it or not there.
export const refuseForeignPaths = (places: Places): void => {
  const { starter, inForce, link } = places;
  for (const path of [starter, inForce]) {
    if (isThere(path) && !lstatSync(path).isFile()) throw notFromHere(path);
  }
  if (isThere(link) && !leadsHere(places)) throw notFromHere(link);
};
