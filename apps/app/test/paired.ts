// Not a test itself.
import { Home } from '../src/line/home.ts';
import { beginPairing } from './begin-pairing.ts';
import type { MemoryShelf } from './memory-shelf.ts';
import type { PairingWorld } from './pairing-world.ts';
import { pairingAt, pairingWorld } from './pairing-world.ts';

export const keyOn = async (shelf: MemoryShelf): Promise<string | undefined> =>
  (await Home.open(shelf))?.own.pair.publicKey;

// A browser that is a member already.
export const paired = async (): Promise<PairingWorld & { key: string | undefined }> => {
  const made = await pairingWorld();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'joined');
  return { ...made, key: await keyOn(made.shelf) };
};
