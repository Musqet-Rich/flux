import { existsSync, readFileSync, realpathSync } from 'node:fs';

import { dataFolder } from '../data-folder.ts';
import type { InstalledProgram } from '../service/installed-program.ts';
import { serviceFile, type ServiceFileRead } from '../service/service-file.ts';
import { unitFile } from '../service/unit-file.ts';

// The one on a Mac and the one on Linux.
const servicesOf = (home: string): ServiceFileRead[] =>
  [serviceFile, unitFile].flatMap(({ pathIn, read }) => {
    try {
      return read(readFileSync(pathIn(home), 'utf8')) ?? [];
    } catch {
      return [];
    }
  });

// The data folder that the next start of this installed fluxd has: that of its service, if it is one, and else
// that of whoever types this. Nothing if it is not there.
export const dataOfProgram = (
  { starter }: InstalledProgram,
  env: NodeJS.ProcessEnv,
  home: string,
): string | undefined => {
  const service = servicesOf(home).find((one) => one.starter === starter);
  const folder = dataFolder(service?.env ?? env, home);
  return existsSync(folder) ? realpathSync.native(folder) : undefined;
};
