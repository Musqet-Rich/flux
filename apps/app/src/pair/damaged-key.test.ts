import { keyPair } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { beginPairing } from '../../test/begin-pairing.ts';
import { keyOn, paired } from '../../test/paired.ts';
import { pairingAt } from '../../test/pairing-world.ts';
import { Home } from '../line/home.ts';

// A key that has the right shape and does not work, or not for a moment.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each<[string, () => Promise<object>]>([
  ['another private key', async () => ({ privateKey: (await keyPair.make()).privateKey })],
  ['the public key of another', () => Promise.resolve({ publicKey: 'A'.repeat(43) })],
])('a browser that has %s can be paired again', async (_, damage) => {
  const made = await paired();
  const { shelf } = made;
  const { pair, ...rest } = shelf.value as { pair: object };
  shelf.value = { ...rest, pair: { ...pair, ...(await damage()) } };
  await expect(Home.open(shelf)).rejects.toMatchObject({ code: 'damaged' });
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  const { home } = await pairingAt(pairing, 'joined');
  expect((await Home.open(shelf))?.id).toBe(home.id);
  expect(home.own.box.id).toBe(made.box.id);
});

test('a key that works is never replaced without the question', async () => {
  const made = await paired();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'asking');
  expect(await keyOn(made.shelf)).toBe(made.key);
});

// The browser fails to use a key that is whole, once.
const failsOnce = (): void => {
  vi.spyOn(crypto.subtle, 'deriveBits').mockRejectedValueOnce(new Error('not now'));
};

test('nor is one that failed for a moment as the pairing began', async () => {
  const made = await paired();
  failsOnce();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'asking');
  expect(await keyOn(made.shelf)).toBe(made.key);
});

test('nor is the key of another tab that fails just as the box says yes', async () => {
  const made = await paired();
  const { shelf } = made;
  const other = shelf.value;
  shelf.value = undefined;
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  // Another tab was paired meanwhile.
  shelf.value = other;
  await made.box.end.got.count(1);
  // All that is left is to keep it.
  failsOnce();
  await made.approve();
  await pairingAt(pairing, 'cannot');
  expect(await keyOn(shelf)).toBe(made.key);
});
