import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { inForce } from '../service/in-force.ts';
import { isThere } from './is-there.ts';
import { isWhole } from './is-whole.ts';
import { leadsHere } from './leads-here.ts';
import type { Places } from './places-in.ts';
import { quoted } from './quoted.ts';

const canStart = (starter: string): boolean => {
  try {
    accessSync(starter, constants.X_OK);
    return lstatSync(starter).isFile();
  } catch {
    return false;
  }
};

export interface Installed {
  // What to tell the person.
  readonly says: string;
  // Whether it is the version that was asked for, with nothing wrong.
  readonly isFine: boolean;
  // What to type before the same line installs it anew.
  readonly toMove?: string;
}

// What to say of the fluxd that is installed. Mends nothing.
export const whatIsInstalled = (
  places: Places,
  version: string,
  keys: readonly string[],
): Installed => {
  const { program, versions, starter, link } = places;
  const current = inForce.read(readFileSync(places.inForce, 'utf8')).current?.version;
  const isWell =
    current !== undefined && canStart(starter) && isWhole(join(versions, current), current, keys);
  if (!isWell) {
    return {
      isFine: false,
      says: `fluxd is installed in ${program}, but it is not as it was signed. Nothing was changed.`,
      toMove: `mv ${quoted(program)} ${quoted(`${program}.damaged`)}`,
    };
  }
  if (!leadsHere(places)) {
    return {
      isFine: false,
      says: isThere(link)
        ? `fluxd ${current} is installed already, but ${link} is something else. Nothing was changed. fluxd itself is ${starter}`
        : `fluxd ${current} is installed already, but the command for it is gone. Nothing was changed. To make it again: ln -s ${quoted(starter)} ${quoted(link)}`,
    };
  }
  return current === version
    ? {
        isFine: true,
        says: `fluxd ${current} is installed already. Nothing was changed.`,
      }
    : {
        isFine: false,
        says: `fluxd ${current} is installed already. Nothing was changed. To change it: fluxd update`,
      };
};
