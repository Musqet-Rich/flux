import { join } from 'node:path';

import { lookBeforeRemove } from '../src/remove/look-before-remove.ts';
import type { ToRemove } from '../src/remove/to-remove.ts';
import { installedProgram } from '../src/service/installed-program.ts';
import { launchd } from '../src/service/launchd.ts';
import { type InstallWorld, version } from './install-world.ts';
import { onlyTemp } from './only-temp.ts';

// Vitest that is started in another folder than that of the repo has no such plugin.
const mustHaveGuard = (): void => {
  if (!String(lookBeforeRemove).includes(onlyTemp.sorry)) {
    throw new TypeError(
      'this fluxd may delete anywhere. Start the tests in the folder of the repo.',
    );
  }
};

// What a test gives to `removeFluxd` for the fluxd that is installed there. Nobody is asked.
export const toRemoveThere = (
  { home, places, launchctl }: Pick<InstallWorld, 'home' | 'places' | 'launchctl'>,
  print: (text: string) => void,
): ToRemove => {
  mustHaveGuard();
  return {
    env: {},
    home,
    uid: 501,
    print,
    program: () => installedProgram(join(places.versions, version, 'fluxd.mjs')),
    launchd: launchd(501, launchctl, 1),
    isWithData: false,
    ask: undefined,
    askForGood: undefined,
    atWork: () => Promise.resolve([]),
    // Not the programs of this machine.
    endAgents: async (_, endFluxd) => {
      await endFluxd();
      return { ended: 0, running: [], others: [] };
    },
  };
};
