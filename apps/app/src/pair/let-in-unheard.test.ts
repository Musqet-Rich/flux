import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { beginPairing } from '../../test/begin-pairing.ts';
import type { PairingWorld } from '../../test/pairing-world.ts';
import { pairingAt, pairingWorld } from '../../test/pairing-world.ts';
import type { Pairing } from './pairing.ts';

// The box has said yes, and the line was lost before this browser heard of it (3-security, 3.1,
// rule 4).

beforeEach(() => {
  vi.useFakeTimers({
    now: 1_800_000_000_000,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Approved, but not a word of it arrives.
const unheard = async (): Promise<{ made: PairingWorld; pairing: Pairing; key: string }> => {
  const made = await pairingWorld();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  made.relay.toApp = () => {};
  await made.approve();
  made.relay.toApp = (data, pass) => {
    pass(data);
  };
  return { made, pairing, key: made.box.end.candidate?.key ?? '' };
};

test('it calls again with the same key, as a member, and is in', async () => {
  const { made, pairing, key } = await unheard();
  const [first] = made.box.calls.all;
  first?.end();
  const { home } = await pairingAt(pairing, 'joined');
  expect(home.own.pair.publicKey).toBe(key);
  expect(home.members.now()).toHaveLength(2);
  const [, second] = made.box.calls.all;
  expect(second?.caller).toBe(first?.caller);
  // No link and no digits, on a line that is over by now.
  expect(second?.got.all.filter(({ type }) => type !== 'members')).toEqual([]);
  expect(second?.isOver).toBe(true);
});

test('a phone that wakes without a network asks until there is one', async () => {
  const { made, pairing } = await unheard();
  made.relay.isReachable = false;
  pairing.returned(true);
  await vi.advanceTimersByTimeAsync(6000);
  expect(pairing.now()).toEqual({ is: 'connecting' });
  expect(made.relay.sockets.all).toHaveLength(4);
  made.relay.isReachable = true;
  await vi.advanceTimersByTimeAsync(8000);
  await pairingAt(pairing, 'joined');
});

test('it does not ask for ever', async () => {
  const { made, pairing } = await unheard();
  made.relay.isReachable = false;
  pairing.returned(true);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(pairing.now()).toEqual({ is: 'ended', why: 'not_let_in' });
  expect(made.relay.sockets.all).toHaveLength(7);
  expect(made.shelf.value).toBeUndefined();
});

test('nobody is asked once the page has gone on', async () => {
  const { made, pairing } = await unheard();
  made.relay.isReachable = false;
  pairing.returned(true);
  await vi.advanceTimersByTimeAsync(500);
  pairing.close();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(made.relay.sockets.all).toHaveLength(2);
});

test('a second new network while it asks is no answer', async () => {
  const { made, pairing } = await unheard();
  pairing.returned(true);
  pairing.returned(true);
  await pairingAt(pairing, 'joined');
  expect(made.relay.sockets.all).toHaveLength(3);
});

test('nor is one between two calls, and the old digits are gone', async () => {
  const { made, pairing } = await unheard();
  made.relay.isReachable = false;
  pairing.returned(true);
  await vi.advanceTimersByTimeAsync(500);
  expect(pairing.now()).toEqual({ is: 'connecting' });
  made.relay.isReachable = true;
  pairing.returned(true);
  await pairingAt(pairing, 'joined');
  expect(vi.getTimerCount()).toBe(0);
});

test('whoever closes it as it starts to ask is not called for', async () => {
  const { made, pairing } = await unheard();
  pairing.watch(() => {
    pairing.close();
  });
  pairing.returned(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(made.relay.sockets.all).toHaveLength(1);
});
