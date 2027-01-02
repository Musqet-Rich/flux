import { join } from 'node:path';

import { launchd } from '../src/service/launchd.ts';
import { installedProgram } from '../src/service/installed-program.ts';
import { lookBeforeRemove } from '../src/remove/look-before-remove.ts';
import { removeFluxd } from '../src/remove/remove-fluxd.ts';
import type { ToRemove } from '../src/remove/to-remove.ts';
import { boxedWorld } from './boxed-world.ts';
import { onlyTemp } from './only-temp.ts';
import { type InstallWorld, version } from './install-world.ts';

export interface Removal {
  readonly code: number;
  readonly screen: string;
}

export interface RemoveWorld extends InstallWorld {
  // `fluxd remove` as typed at a terminal, with a stand-in for launchctl.
  readonly remove: (how?: Partial<ToRemove>) => Promise<Removal>;
}

// Vitest that is started in another folder than that of the repo has no such plugin.
const mustHaveGuard = (): void => {
  if (!String(lookBeforeRemove).includes(onlyTemp.sorry)) {
    throw new TypeError(
      'this fluxd may delete anywhere. Start the tests in the folder of the repo.',
    );
  }
};

// What a test gives to `removeFluxd` for the fluxd that is installed there. Nobody is asked.
export const toRemove = (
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

// A home folder with a box and an installed fluxd that goes on with it.
export const removeWorld = async (installer: string): Promise<RemoveWorld> => {
  const world = await boxedWorld(installer);
  await world.type({ args: ['--keep-box'], platform: 'darwin', uid: 501 });
  return {
    ...world,
    remove: async (how) => {
      let screen = '';
      const at = toRemove(world, (text) => {
        screen += text;
      });
      return { code: await removeFluxd({ ...at, ...how }), screen };
    },
  };
};
