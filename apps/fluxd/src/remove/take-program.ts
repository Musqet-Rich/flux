import { lstatSync, rmSync } from 'node:fs';

import { isThere } from '../install/is-there.ts';
import { leadsHere } from '../install/leads-here.ts';
import type { Places } from '../install/places-in.ts';
import { syncFolder } from '../sync-folder.ts';
import { halfWritten } from './half-written.ts';
import { othersIn } from './others-in.ts';
import { takeVersions } from './take-versions.ts';
import { whoseStarter } from './whose-starter.ts';

const isFile = (path: string): boolean =>
  lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;

export interface Taken {
  // What is not from an installer, or not as it was.
  readonly kept: readonly string[];
  // What nobody can tell that of.
  readonly unknown: readonly string[];
}

// For who has the lock: takes away all that an installation put there, but for its list and its folders, and
// gives the paths of what stays. `data` is the data folder. Never follows a link. `in-force` goes first. From
// then on nothing is installed, and after a stop the line that installs goes through, whatever is there.
export const takeProgram = (places: Places, data: string): Taken => {
  const { program, versions, starter, inForce, link } = places;
  const kept: string[] = [];
  const whose = whoseStarter(places);
  for (const path of [inForce, ...halfWritten(places)]) {
    if (isFile(path)) rmSync(path);
    else if (isThere(path)) kept.push(path);
  }
  syncFolder(program);
  kept.push(...takeVersions(versions));
  const unknown = whose === 'unknown' ? [starter] : [];
  if (whose === 'ours') rmSync(starter);
  else if (whose === 'other' && isThere(starter)) kept.push(starter);
  if (leadsHere(places)) rmSync(link);
  else if (isThere(link)) kept.push(link);
  kept.push(...othersIn(places, data));
  return { kept, unknown };
};
