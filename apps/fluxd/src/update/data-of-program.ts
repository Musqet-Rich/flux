import { existsSync, readFileSync, realpathSync } from 'node:fs';

import { dataFolder } from '../data-folder.ts';
import type { InstalledProgram } from '../service/installed-program.ts';
import { serviceFile, type ServiceFileRead } from '../service/service-file.ts';

const serviceOf = (home: string): ServiceFileRead | undefined => {
  try {
    return serviceFile.read(readFileSync(serviceFile.pathIn(home), 'utf8'));
  } catch {
    return undefined;
  }
};

// The data folder that the next start of this installed fluxd has: that of its service, if it is one, and else
// that of whoever types this. Nothing if it is not there.
export const dataOfProgram = (
  { starter }: InstalledProgram,
  env: NodeJS.ProcessEnv,
  home: string,
): string | undefined => {
  const service = serviceOf(home);
  const folder = dataFolder(service?.starter === starter ? service.env : env, home);
  return existsSync(folder) ? realpathSync.native(folder) : undefined;
};
