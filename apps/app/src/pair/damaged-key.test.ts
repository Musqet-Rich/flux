import { afterEach, expect, test, vi } from 'vitest';

import { beginPairing } from '../../test/begin-pairing.ts';
import { pairingAt, pairingWorld } from '../../test/pairing-world.ts';
import { person } from '../../test/scripted-box.ts';
import { trials } from '../../test/trials.ts';
import { Home } from '../line/home.ts';
import { makeKey } from '../line/make-key.ts';
import type { StoredPair } from '../line/stored-pair.ts';
import type { WrappedKey } from '../line/wrapped-key.ts';

// A wrapped key that has the right shape and does not open (3-security, 2.3).

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// A browser that keeps its key wrapped, and was paired once already.
const paired = async () => {
  const made = await pairingWorld();
  made.trial.mockImplementation(trials.loses);
  made.shelf.losesKeys = true;
  const [box, key] = await Promise.all([person(), makeKey(trials.loses)]);
  const at = { id: box.id, key: box.pair.publicKey };
  await Home.keep(made.shelf, { ...key, relay: 'https://relay.invalid', box: at });
  const { wrapped } = key.stored;
  if (wrapped === undefined) throw new Error('it was not wrapped');
  return { ...made, key, wrapped };
};

const oneByte = ({ bytes, ...rest }: WrappedKey): WrappedKey => {
  const changed = new Uint8Array(bytes.slice(0));
  changed[20] = (changed[20] ?? 0) ^ 1;
  return { ...rest, bytes: changed.buffer };
};

test.each<[string, (wrapped: WrappedKey) => Partial<StoredPair>]>([
  ['one changed byte', (wrapped) => ({ wrapped: oneByte(wrapped) })],
  ['no bytes', (wrapped) => ({ wrapped: { ...wrapped, bytes: new ArrayBuffer(0) } })],
  ['another nonce', (wrapped) => ({ wrapped: { ...wrapped, iv: new Uint8Array(12) } })],
  ['the public key of another', () => ({ publicKey: 'A'.repeat(43) })],
])('a browser whose key has %s can be paired again', async (_, damage) => {
  const made = await paired();
  const { shelf, wrapped } = made;
  const { pair, ...rest } = shelf.value as { pair: StoredPair };
  shelf.value = { ...rest, pair: { ...pair, ...damage(wrapped) } };
  await expect(Home.open(shelf)).rejects.toMatchObject({ code: 'damaged' });
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  const { home } = await pairingAt(pairing, 'joined');
  expect((await Home.open(shelf))?.id).toBe(home.id);
  expect(home.own.box.id).toBe(made.box.id);
});

test('a wrapped key that works is never replaced without the question', async () => {
  const made = await paired();
  const { shelf, key } = made;
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'asking');
  expect((await Home.open(shelf))?.own.pair.publicKey).toBe(key.pair.publicKey);
});

// The browser fails to open a key that is whole, once.
const failsOnce = (): void => {
  vi.spyOn(crypto.subtle, 'unwrapKey').mockRejectedValueOnce(new Error('not now'));
};

test('nor is one that failed for a moment as the pairing began', async () => {
  const made = await paired();
  const { shelf, key } = made;
  failsOnce();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'asking');
  expect((await Home.open(shelf))?.own.pair.publicKey).toBe(key.pair.publicKey);
});

test('nor is the key of another tab that fails just as the box says yes', async () => {
  const made = await paired();
  const { shelf, key } = made;
  const other = shelf.value;
  shelf.value = undefined;
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  // Another tab was paired meanwhile.
  shelf.value = other;
  failsOnce();
  await made.approve();
  await pairingAt(pairing, 'cannot');
  expect((await Home.open(shelf))?.own.pair.publicKey).toBe(key.pair.publicKey);
});
