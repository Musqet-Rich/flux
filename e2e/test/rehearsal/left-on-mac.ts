import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { thrownAwayMac } from '../beside/thrown-away-mac.ts';
import { file, type Installed, service } from '../service-here.ts';

const isKnownToLaunchd = (): boolean => {
  thrownAwayMac();
  return spawnSync('/bin/launchctl', ['print', service]).status === 0;
};

// What there is of an installation on this Mac.
export const leftOnMac = ({ program, data }: Installed): string[] => {
  const parts = [
    ['the file of the service', file],
    ['the command', join(homedir(), '.local/bin/fluxd')],
    ['the program', program],
    ['the data', join(data, 'key')],
  ] as const;
  const found = parts.flatMap(([name, path]) =>
    lstatSync(path, { throwIfNoEntry: false }) === undefined ? [] : [name],
  );
  return isKnownToLaunchd() ? ['the service', ...found] : found;
};
