import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { type InForce, inForce } from './in-force.ts';

export interface InstalledProgram {
  // The folder with the starter in it, `in-force` and the folder of each version.
  readonly folder: string;
  // What the service runs, and what `fluxd` is at a terminal.
  readonly starter: string;
  readonly inForce: InForce;
}

// The installed fluxd that this file is a version of. Nothing if it is a build from a checkout.
export const installedProgram = (file: string): InstalledProgram | undefined => {
  const versions = dirname(dirname(file));
  const folder = dirname(versions);
  const starter = join(folder, 'fluxd');
  if (basename(versions) !== 'versions') return undefined;
  if (statSync(starter, { throwIfNoEntry: false })?.isFile() !== true) return undefined;
  try {
    return {
      folder,
      starter,
      inForce: inForce.read(readFileSync(join(folder, 'in-force'), 'utf8')),
    };
  } catch {
    return undefined;
  }
};
