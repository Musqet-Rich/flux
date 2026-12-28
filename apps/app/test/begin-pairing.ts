// Not a test itself.
import type { PairingOptions } from '../src/pair/pairing.ts';
import { Pairing } from '../src/pair/pairing.ts';
import type { PairingWorld } from './pairing-world.ts';

// A pairing that has started, with a new link if none is given.
export const beginPairing = (
  { shelf, trial, link }: PairingWorld,
  { link: given = link(), ...more }: Partial<PairingOptions> = {},
): Pairing => {
  const pairing = new Pairing({ link: given, shelf, trial, name: 'Firefox on Linux', ...more });
  pairing.start();
  return pairing;
};
