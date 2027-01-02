import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { installList } from '../install/install-list.ts';
import type { Places } from '../install/places-in.ts';
import type { InstalledProgram } from '../service/installed-program.ts';
import { StartError } from '../start-error.ts';
import { visible } from './visible.ts';

export interface ProgramToRemove {
  readonly program: InstalledProgram;
  // What the installer has written down.
  readonly lines: readonly string[];
  // Programs that a person has moved out of the way with the line that the installer names for it.
  readonly movedAway: readonly string[];
}

const sameFolder = (one: string, other: string): boolean =>
  existsSync(other) && realpathSync.native(one) === realpathSync.native(other);

const movedAway = ({ program }: Places): string[] =>
  readdirSync(dirname(program))
    .filter((name) => name.startsWith(`${basename(program)}.damaged`))
    .map((name) => join(dirname(program), name));

// The program and what its installer has written down, or it says why it cannot be removed.
export const programToRemove = (
  program: InstalledProgram | undefined,
  places: Places,
): ProgramToRemove => {
  if (program === undefined) {
    throw new StartError(
      'only an installed fluxd can be removed, and this one is not installed. Nothing was changed.',
    );
  }
  const lines = installList.read(places.list);
  const isFolder = [places.program, places.versions].every(
    (path) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true,
  );
  if (lines === undefined || !isFolder || !sameFolder(program.folder, places.program)) {
    throw new StartError(
      `the fluxd in ${visible(program.folder)} was not put there by an installer, or its list is gone, so nobody can say what is its own. Nothing was changed. To take it away yourself: fluxd service remove, if it is a service, and then delete that folder.`,
    );
  }
  return { program, lines, movedAway: movedAway(places) };
};
