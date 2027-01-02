import { lstatSync, readFileSync } from 'node:fs';

import { isSameFile } from '../service/is-same-file.ts';
import { unitFile } from '../service/unit-file.ts';
import { StartError } from '../start-error.ts';
import { visible } from './visible.ts';

// On Linux the removal does not end the service yet. Without its program systemd would try to start it every 3
// seconds from then on, so its file is in the way. Only one that is known to be of another fluxd is not.
export const refuseUnit = (home: string, starter: string): void => {
  const file = unitFile.pathIn(home);
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return;
  const its = there.isFile() ? unitFile.read(readFileSync(file, 'utf8')) : undefined;
  if (its !== undefined && !isSameFile(its.starter, starter)) return;
  throw new StartError(
    `fluxd is a service here (${visible(file)}), and that has to go first. Nothing was changed. Type these, one after the other: fluxd service remove, and then the same again.`,
  );
};
