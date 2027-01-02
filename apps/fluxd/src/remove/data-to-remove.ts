import { dataFolder } from '../data-folder.ts';
import type { ServiceFileRead } from '../service/service-file.ts';
import { StartError } from '../start-error.ts';
import { realFolder } from './real-folder.ts';
import { typedPath } from './typed-path.ts';
import { visible } from './visible.ts';

// The data folder that this is about, by its real path if it is there: that of the service, if it is one of
// this fluxd, and else that of the terminal. If the two differ it says what to type for each, as nobody can
// know which one is meant. `typed`: what was typed.
export const dataToRemove = (
  env: NodeJS.ProcessEnv,
  home: string,
  service: ServiceFileRead | undefined,
  typed: string,
): string => {
  const here = realFolder(dataFolder(env, home));
  if (service === undefined) return here;
  const its = realFolder(dataFolder(service.env, home));
  if (its === here || (env['FLUXD_DATA'] ?? '') === '') return its;
  const path = typedPath(here);
  throw new StartError(
    [
      `the service has its data in ${visible(its)}, but FLUXD_DATA is ${visible(here)} here. Nothing was changed.`,
      `For the one of the service, type: env -u FLUXD_DATA ${typed}`,
      path === undefined
        ? `For the other one, type these, one after the other, with FLUXD_DATA as it is: fluxd service remove; ${typed}`
        : `For the other one, type these, one after the other: fluxd service remove; env FLUXD_DATA=${path} ${typed}`,
    ].join('\n'),
  );
};
