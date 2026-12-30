// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { pairingAt } from '../../test/pairing-world.ts';
import type { StartWorld } from '../../test/start-world.ts';
import { startAt, startWorld } from '../../test/start-world.ts';
import { trials } from '../../test/trials.ts';
import type { WrappedValue } from '../../test/wrapped-value.ts';
import { wrappedValue } from '../../test/wrapped-value.ts';
import { KeepError } from '../line/keep-error.ts';

// A device that a build for trials paired with an encrypted key (3-security, 2.3).

afterEach(() => {
  vi.unstubAllGlobals();
});

// `loses`: the browser still has the fault.
const old = async (way: 'gives' | 'loses'): Promise<StartWorld & WrappedValue> => {
  const [made, wrapped] = await Promise.all([startWorld(), wrappedValue()]);
  made.shelf.value = wrapped.value;
  made.shelf.losesKeys = way === 'loses';
  made.trial.mockImplementation(trials[way]);
  return { ...made, ...wrapped };
};

test('without a link, in a browser that still loses keys: the warning', async () => {
  const { visit, shelf, value, relay } = await old('loses');
  expect((await startAt(visit().start, 'cannot')).error.code).toBe('loses_key');
  expect(shelf.changes).toBe(0);
  expect(shelf.value).toBe(value);
  expect(relay.sockets.all).toEqual([]);
});

test('without a link, in one that was mended: pair this device again', async () => {
  const { visit, shelf, value } = await old('gives');
  const { error } = await startAt(visit().start, 'cannot');
  expect(error.message).toContain('Pair this device again');
  expect(shelf.value).toBe(value);
});

test('without a link, if storage fails as it is tried: that, and no word of lost keys', async () => {
  const { visit, shelf, value, trial } = await old('gives');
  trial.mockRejectedValue(new KeepError('no_storage'));
  expect((await startAt(visit().start, 'cannot')).error.code).toBe('no_storage');
  expect(shelf.value).toBe(value);
});

test('with a link, in one that was mended: it is paired, and the old key gives way', async () => {
  const { visit, newLink, approve, shelf, pair } = await old('gives');
  const { start } = visit(newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  await approve();
  const { home } = await pairingAt(pairing, 'joined');
  await startAt(start, 'ready');
  expect(home.own.pair.publicKey).not.toBe(pair.publicKey);
  expect(shelf.value).not.toHaveProperty('pair.wrapped');
  await startAt(visit().start, 'ready');
});

test('with a link, in one that still loses keys: the warning, and nothing is touched', async () => {
  const { visit, newLink, shelf, value, relay } = await old('loses');
  const { pairing } = await startAt(visit(newLink()).start, 'pairing');
  expect((await pairingAt(pairing, 'cannot')).error.code).toBe('loses_key');
  expect(shelf.changes).toBe(0);
  expect(shelf.value).toBe(value);
  expect(relay.sockets.all).toEqual([]);
});

test('one that has the normal key as well goes on as it was', async () => {
  const { visit, shelf, value, pair } = await old('gives');
  const { privateKey } = pair;
  shelf.value = { ...value, pair: { ...value.pair, privateKey } };
  const { parts } = await startAt(visit().start, 'ready');
  expect(parts.connection.now().state).not.toBe('closed');
});
