import { removeFluxd } from '../src/remove/remove-fluxd.ts';
import type { ToRemove } from '../src/remove/to-remove.ts';
import type { InstallWorld } from './install-world.ts';
import { keptInstall } from './kept-install.ts';
import { toRemoveThere } from './to-remove-there.ts';

export interface Removal {
  readonly code: number;
  readonly screen: string;
}

export interface RemoveWorld extends InstallWorld {
  // `fluxd remove` as typed at a terminal, with a stand-in for launchctl.
  readonly remove: (how?: Partial<ToRemove>) => Promise<Removal>;
}

// A home folder with a box and an installed fluxd that goes on with it.
export const removeWorld = async (installer: string): Promise<RemoveWorld> => {
  const world = await keptInstall.forTest(installer);
  return {
    ...world,
    remove: async (how) => {
      let screen = '';
      const at = toRemoveThere(world, (text) => {
        screen += text;
      });
      return { code: await removeFluxd({ ...at, ...how }), screen };
    },
  };
};
