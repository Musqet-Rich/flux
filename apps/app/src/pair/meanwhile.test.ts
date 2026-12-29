import { afterEach, expect, test, vi } from 'vitest';

import { beginPairing } from '../../test/begin-pairing.ts';
import { keyOn } from '../../test/paired.ts';
import type { PairingWorld } from '../../test/pairing-world.ts';
import { pairingAt, pairingWorld } from '../../test/pairing-world.ts';
import type { Pairing } from './pairing.ts';

// Another tab pairs this browser while the digits show. What it kept is not what the person agreed
// to give up, so they are asked before it is replaced (3-security, 3.1).

afterEach(() => {
  vi.unstubAllGlobals();
});

const joins = async (made: PairingWorld, pairing: Pairing): Promise<void> => {
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'joined');
};

// The box of `pairing` has said yes, after a box of another network was quicker in another tab.
const late = async () => {
  const mine = await pairingWorld();
  const pairing = beginPairing(mine);
  await pairingAt(pairing, 'digits');
  const other = await pairingWorld();
  const { shelf } = mine;
  await joins(other, beginPairing({ ...other, shelf }));
  const key = await keyOn(shelf);
  const kept = JSON.stringify(shelf.value);
  await mine.approve();
  await pairingAt(pairing, 'asking');
  return { mine, other, shelf, pairing, key, kept };
};

test('the key of the other tab stays, and nothing of this network comes to it', async () => {
  const { shelf, kept, mine, pairing } = await late();
  expect(JSON.stringify(shelf.value)).toBe(kept);
  expect(kept).not.toContain(mine.box.id);
  pairing.close();
  pairing.start();
  expect(pairing.now().is).toBe('asking');
  expect(JSON.stringify(shelf.value)).toBe(kept);
});

test('it is replaced once the person says so, and the box is not called again', async () => {
  const { shelf, key, mine, pairing } = await late();
  const calls = mine.box.calls.all.length;
  pairing.start();
  const { home } = await pairingAt(pairing, 'joined');
  expect(home.own.box.id).toBe(mine.box.id);
  expect(home.members.now().length).toBeGreaterThan(0);
  expect(await keyOn(shelf)).toBe(home.own.pair.publicKey);
  expect(home.own.pair.publicKey).not.toBe(key);
  expect(mine.box.calls.all).toHaveLength(calls);
  pairing.start();
  expect(pairing.now().is).toBe('joined');
});

test('if one more tab pairs before the person has said so, it is asked once more', async () => {
  const { shelf, pairing, key } = await late();
  const third = await pairingWorld();
  await joins(third, beginPairing({ ...third, shelf }, { before: key }));
  const kept = JSON.stringify(shelf.value);
  pairing.start();
  expect(pairing.now().is).toBe('connecting');
  await pairingAt(pairing, 'asking');
  expect(JSON.stringify(shelf.value)).toBe(kept);
  pairing.start();
  await pairingAt(pairing, 'joined');
});
