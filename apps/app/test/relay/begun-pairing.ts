// A browser that has opened the link of a pairing. Not a test itself.
import type { PairingLink } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { Connection } from '../../src/connection/connection.ts';
import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import { Pairing } from '../../src/pair/pairing.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { trials } from '../trials.ts';
import { connect } from './connect.ts';

export interface BegunPairing {
  pairing: Pairing;
  shelf: MemoryShelf;
  // The page is loaded again, with what the browser has kept.
  visit: () => Promise<Connection>;
}

export const begunPairing = (link: PairingLink): BegunPairing => {
  const shelf = new MemoryShelf();
  const trial = trials.gives;
  const pairing = new Pairing({ link, shelf, trial, name: 'A browser', before: undefined });
  onTestFinished(() => {
    pairing.close();
  });
  pairing.start();
  const visit = async (): Promise<Connection> => {
    const home = await Home.open(shelf);
    if (home === undefined) throw new Error('nothing was kept');
    return connect(relaySeam(home));
  };
  return { pairing, shelf, visit };
};
