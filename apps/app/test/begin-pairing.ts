// Not a test itself.
import type { PairingOptions } from '../src/pair/pairing.ts';
import { Pairing } from '../src/pair/pairing.ts';
import type { PairingWorld } from './pairing-world.ts';

// A pairing that has started, with a new link if none is given. `before` is who the browser was.
export const beginPairing = (
  { shelf, trial, link }: PairingWorld,
  { link: given = link(), ...more }: Partial<PairingOptions> = {},
): Pairing => {
  const name = 'Firefox on Linux';
  const pairing = new Pairing({ link: given, shelf, trial, name, before: undefined, ...more });
  pairing.start();
  return pairing;
};
