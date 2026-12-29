// A browser that is pairing with a real fluxd. Not a test itself.
import { onTestFinished } from 'vitest';

import type { Agent } from '../../../fluxd/src/agent/agent.ts';
import type { Connection } from '../../src/connection/connection.ts';
import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import { Pairing } from '../../src/pair/pairing.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { pairingAt } from '../pairing-world.ts';
import { connect } from './connect.ts';
import type { FluxdThatPairs } from './fluxd-that-pairs.ts';
import { fluxdThatPairs } from './fluxd-that-pairs.ts';

export interface NewAtFluxd extends Omit<FluxdThatPairs, 'digits' | 'link'> {
  pairing: Pairing;
  // Both show digits, and the terminal waits for its answer.
  digits: { app: string; box: string | undefined };
  // The page is loaded again, with what the browser has kept.
  visit: () => Promise<Connection>;
}

export const newAtFluxd = async (agent?: Agent): Promise<NewAtFluxd> => {
  const { link, digits: shown, ...fluxd } = await fluxdThatPairs(agent);
  const shelf = new MemoryShelf();
  const pairing = new Pairing({
    link,
    shelf,
    trial: (value) => Promise.resolve(structuredClone(value)),
    name: 'A browser',
    before: undefined,
  });
  onTestFinished(() => {
    pairing.close();
  });
  pairing.start();
  const { digits } = await pairingAt(pairing, 'digits');
  return {
    ...fluxd,
    pairing,
    digits: { app: digits, box: await shown() },
    visit: async () => {
      const home = await Home.open(shelf);
      if (home === undefined) throw new Error('nothing was kept');
      return connect(relaySeam(home));
    },
  };
};
