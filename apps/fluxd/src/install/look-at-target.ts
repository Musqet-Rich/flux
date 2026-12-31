import { readdirSync } from 'node:fs';

import { whatStays } from '../aside/what-stays.ts';
import { errorCode } from '../error-code.ts';
import { installList } from './install-list.ts';
import { isThere } from './is-there.ts';
import { leadsHere } from './leads-here.ts';
import { notFromHere } from './not-from-here.ts';
import type { Places } from './places-in.ts';
import { type Installed, whatIsInstalled } from './what-is-installed.ts';

const namesIn = (folder: string): string[] => {
  try {
    return readdirSync(folder);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return [];
    throw error;
  }
};

// What an installation makes there before it has its list.
const early = /^(?:install-list\.new|\.lock-.*)$/u;

// What is there already, or nothing if fluxd can be installed here, also after an installation that was cut
// off. Refuses if something that is not from an installer is in the way.
export const lookAtTarget = (
  places: Places,
  version: string,
  keys: readonly string[],
): Installed | undefined => {
  const { program, inForce: file, link, list } = places;
  // Written last, so without it nothing is installed, whatever else is there.
  if (isThere(file)) return whatIsInstalled(places, version, keys);
  const names = namesIn(program).filter(
    (name) => !whatStays.isOfTheSystem(name) && !early.test(name),
  );
  if (names.length > 0 && installList.read(list) === undefined) throw notFromHere(program);
  if (isThere(link) && !leadsHere(places)) throw notFromHere(link);
  return undefined;
};
