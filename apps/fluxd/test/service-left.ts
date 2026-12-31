import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { serviceFile } from '../src/service/service-file.ts';
import type { InstallWorld } from './install-world.ts';

export interface ServiceLeft {
  // As `launchctl bootout` does it. The file stays.
  readonly end: () => void;
}

// The service of a fluxd in this home folder: its file, and what the stand-in for launchctl says of it.
export const serviceLeft = (
  { home, places, launchctl, path }: InstallWorld,
  env: Readonly<Record<string, string>> = {},
  starter: string = places.starter,
): ServiceLeft => {
  const file = serviceFile.pathIn(home);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, serviceFile.write({ starter, home, env: { PATH: path, ...env } }));
  const loaded = join(dirname(launchctl), 'loaded');
  writeFileSync(loaded, `x = {\n\tpath = ${file}\n\tstate = running\n\tpid = 77\n}\n`);
  return {
    end: () => {
      rmSync(loaded);
    },
  };
};
