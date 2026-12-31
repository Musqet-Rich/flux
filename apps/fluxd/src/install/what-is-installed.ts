import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { inForce } from '../service/in-force.ts';
import { isThere } from './is-there.ts';
import { isWhole } from './is-whole.ts';
import { installList } from './install-list.ts';
import { isTooOld } from './is-too-old.ts';
import { leadsHere } from './leads-here.ts';
import type { Places } from './places-in.ts';
import { toType } from './to-type.ts';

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
  // What to type before a line that installs it anew.
  readonly toMove?: string;
}

export interface ThisRelease {
  // The version of this installer.
  readonly version: string;
  readonly keys: readonly string[];
  readonly keepLine: string;
}

// What to say of the fluxd that is installed. Mends nothing.
export const whatIsInstalled = (
  places: Places,
  { version, keys, keepLine }: ThisRelease,
): Installed => {
  const { program, versions, starter, link } = places;
  const known = inForce.read(readFileSync(places.inForce, 'utf8'));
  const current = known.current?.version;
  const isOurs = installList.read(places.list) !== undefined && !isTooOld(version, known);
  const orKeep = isOurs
    ? `\nIf that does not help, this puts fluxd ${version} in its place and leaves your data as it is:\n  ${keepLine}`
    : '';
  const isWell =
    current !== undefined && canStart(starter) && isWhole(join(versions, current), current, keys);
  if (!isWell) {
    const says = `fluxd is installed in ${program}, but it is not as it was signed. Nothing was changed.`;
    return isOurs
      ? { isFine: false, says: `${says} Try this first: fluxd update${orKeep}` }
      : { isFine: false, says, toMove: toType.moveAway(places) };
  }
  if (!leadsHere(places)) {
    return {
      isFine: false,
      says: isThere(link)
        ? `fluxd ${current} is installed already, but ${link} is something else. Nothing was changed. fluxd itself is ${starter}`
        : `fluxd ${current} is installed already, but the command for it is gone. Nothing was changed. To make it again: ${toType.linkAgain(places)}`,
    };
  }
  return current === version
    ? {
        isFine: true,
        says: `fluxd ${current} is installed already. Nothing was changed.`,
      }
    : {
        isFine: false,
        says: `fluxd ${current} is installed already. Nothing was changed. To change it: fluxd update${orKeep}`,
      };
};
