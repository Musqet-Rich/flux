import { lstatSync, readFileSync, realpathSync, type Stats } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { inForce, type InForce, type InstalledVersion } from '../service/in-force.ts';
import { isOnlyOurs } from './is-only-ours.ts';
import type { NotPlaced } from './not-placed.ts';
import { notPlaced } from './not-placed.ts';

export interface ProgramNow {
  readonly ok: true;
  // The folder of the versions, by its real path.
  readonly versions: string;
  // The text of `in-force`, and what it says.
  readonly text: string;
  readonly says: InForce & { readonly current: InstalledVersion };
}

const lookAt = (path: string): Stats | undefined => lstatSync(path, { throwIfNoEntry: false });

const isOwn = (folder: Stats | undefined): boolean =>
  folder?.isDirectory() === true && isOnlyOurs(folder);

const textOf = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
};

// The installed program as it is now, if it is as an installation leaves it. Changes nothing.
export const lookAtProgram = (program: string): ProgramNow | NotPlaced => {
  const versions = join(program, 'versions');
  if (![program, versions].every((folder) => isOwn(lookAt(folder)))) {
    return notPlaced.notUsable(
      'The folder of the installed fluxd is not one that only you can write in. Install fluxd again.',
    );
  }
  const text = textOf(join(program, 'in-force'));
  const { current, ...more } = inForce.read(text ?? '');
  if (text === undefined || current === undefined) {
    return notPlaced.notUsable('Nothing says which fluxd is in force here. Install fluxd again.');
  }
  return { ok: true, versions: realpathSync.native(versions), text, says: { current, ...more } };
};
