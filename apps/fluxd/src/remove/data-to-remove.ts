import { existsSync, realpathSync } from 'node:fs';

import { dataFolder } from '../data-folder.ts';
import { quoted } from '../install/quoted.ts';
import type { ServiceFileRead } from '../service/service-file.ts';
import { StartError } from '../start-error.ts';

const real = (folder: string): string =>
  existsSync(folder) ? realpathSync.native(folder) : folder;

// The data folder that this is about, by its real path if it is there: that of the service, if it is one of
// this fluxd, and else that of the terminal. If the two differ it says what to type for each, as nobody can
// know which one is meant.
export const dataToRemove = (
  env: NodeJS.ProcessEnv,
  home: string,
  service: ServiceFileRead | undefined,
): string => {
  const here = real(dataFolder(env, home));
  if (service === undefined) return here;
  const its = real(dataFolder(service.env, home));
  if (its === here || (env['FLUXD_DATA'] ?? '') === '') return its;
  throw new StartError(
    [
      `the service has its data in ${its}, but FLUXD_DATA is ${here} here. Nothing was changed.`,
      'For the one of the service, type: env -u FLUXD_DATA fluxd remove',
      `For the other one, type these, one after the other: fluxd service remove; env FLUXD_DATA=${quoted(here)} fluxd remove`,
    ].join('\n'),
  );
};
