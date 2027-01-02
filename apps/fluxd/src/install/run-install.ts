import { homedir } from 'node:os';

import { errorCode } from '../error-code.ts';
import { trustedKeys } from '../release/trusted-keys.ts';
import { type SystemdPrograms, systemdPrograms } from '../service/systemd-programs.ts';
import { StartError } from '../start-error.ts';
import type { FromElsewhere } from '../update/find-release.ts';
import { install } from './install.ts';
import { isThere } from './is-there.ts';
import { placesIn } from './places-in.ts';
import type { ToInstallFluxd } from './to-install.ts';

const isInstalled = (): boolean => {
  try {
    return isThere(placesIn(homedir()).inForce);
  } catch {
    return false;
  }
};

export interface ToRun extends Pick<ToInstallFluxd, 'version' | 'temp'>, FromElsewhere {
  // Only a test has others.
  readonly platform?: NodeJS.Platform;
  readonly uid?: number;
  readonly launchctl?: string;
  readonly systemd?: SystemdPrograms;
}

// The installer as it is typed at a terminal: what is asked for, and what comes of it.
export const runInstall = async (about: ToRun): Promise<void> => {
  try {
    process.exitCode = await install({
      keys: trustedKeys,
      args: process.argv.slice(2),
      env: process.env,
      home: homedir(),
      platform: process.platform,
      uid: process.getuid?.(),
      launchctl: '/bin/launchctl',
      systemd: systemdPrograms(),
      print: (line) => {
        console.log(line);
      },
      ...about,
    });
  } catch (error) {
    process.exitCode = 1;
    const code = errorCode(error);
    if (!(error instanceof StartError) && code === undefined) throw error;
    console.error(
      error instanceof StartError
        ? error.message
        : `${isInstalled() ? 'fluxd is installed, but' : 'fluxd is not installed, as'} something could not be read or written (${String(code)}).`,
    );
  }
};
