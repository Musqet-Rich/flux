// A box that is pairing, a relay and a browser in the test. Not a test itself.
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import type { Trial } from '../src/line/shelf.ts';
import type { PairingState } from '../src/pair/pairing-state.ts';
import type { Pairing } from '../src/pair/pairing.ts';
import { HandRelay } from './hand-relay.ts';
import { relayUrl } from './line-world.ts';
import { MemoryShelf } from './memory-shelf.ts';
import type { PairingBox } from './pairing-box.ts';
import { pairingBox } from './pairing-box.ts';
import { reached } from './reached.ts';

export interface PairingWorld extends PairingBox {
  relay: HandRelay;
  shelf: MemoryShelf;
  trial: Mock<Trial>;
}

export const pairingWorld = async (): Promise<PairingWorld> => {
  const made = await pairingBox(relayUrl);
  const relay = new HandRelay(made.box);
  vi.stubGlobal('WebSocket', relay.WebSocket);
  return {
    ...made,
    relay,
    shelf: new MemoryShelf(),
    trial: vi.fn<Trial>((value) => Promise.resolve(structuredClone(value))),
  };
};

// Once the pairing is where a test wants it.
export const pairingAt = async <K extends PairingState['is']>(
  pairing: Pairing,
  is: K,
): Promise<Extract<PairingState, { is: K }>> => {
  await reached(pairing, (state) => state.is === is);
  const now = pairing.now();
  const isIt = (state: PairingState): state is Extract<PairingState, { is: K }> => state.is === is;
  if (!isIt(now)) throw new Error(`the pairing is at ${now.is}`);
  return now;
};
