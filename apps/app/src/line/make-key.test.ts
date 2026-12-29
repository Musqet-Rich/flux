import { keyPair } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { trials } from '../../test/trials.ts';
import { indexedTrial } from './indexed-trial.ts';
import { makeKey } from './make-key.ts';
import type { Trial } from './shelf.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([
  ['gives', 'resolves'],
  ['loses', 'rejects'],
] as const)(
  'in a browser that %s the key no other is made, and none can be copied out',
  async (way, ends) => {
    const generateKey = vi.spyOn(crypto.subtle, 'generateKey');
    const wrapKey = vi.spyOn(crypto.subtle, 'wrapKey');
    await expect(makeKey(trials[way]))[ends].toBeDefined();
    expect(generateKey.mock.calls.map(([, extractable]) => extractable)).not.toContain(true);
    expect(wrapKey).not.toHaveBeenCalled();
  },
);

test('a browser that cannot make the key says so, and nothing else is tried', async () => {
  const generateKey = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error('NotSupportedError')),
  );
  vi.stubGlobal('crypto', { subtle: { generateKey } });
  await expect(makeKey(trials.gives)).rejects.toMatchObject({ code: 'no_key' });
  expect(generateKey).toHaveBeenCalledTimes(1);
  vi.stubGlobal('crypto', {});
  await expect(makeKey(trials.gives)).rejects.toThrow('cannot make the kind of key');
});

test('a key that comes back and is another, or does nothing, is lost', async () => {
  const { privateKey } = await keyPair.make();
  const trial: Trial = (pair) => Promise.resolve({ ...(pair as object), privateKey });
  await expect(makeKey(trial)).rejects.toMatchObject({ code: 'loses_key' });
});

test('a try that is not there any more is no lost key, and there is no pair', async () => {
  const trial = vi.fn<Trial>(() => Promise.resolve());
  await expect(makeKey(trial)).rejects.toMatchObject({ code: 'no_storage' });
});

test('nor is one that does not end, and nobody waits for it for ever', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const trial = vi.fn<Trial>(() => Promise.withResolvers<unknown>().promise);
  const making = Promise.allSettled([makeKey(trial)]);
  await vi.waitFor(() => {
    expect(trial).toHaveBeenCalled();
  });
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await making).toMatchObject([{ status: 'rejected', reason: { code: 'no_storage' } }]);
});

test('two tabs that try at one moment do not mislead each other, and leave nothing', async () => {
  const database = new HandIndexedDb();
  const trial = indexedTrial(database.factory);
  const made = await Promise.all([makeKey(trial), makeKey(trial), makeKey(trial)]);
  expect(new Set(made.map(({ publicKey }) => publicKey)).size).toBe(3);

  database.trouble = 'loses keys';
  const lost = await Promise.allSettled([makeKey(trial), makeKey(trial)]);
  expect(lost).toMatchObject([
    { status: 'rejected', reason: { code: 'loses_key' } },
    { status: 'rejected', reason: { code: 'loses_key' } },
  ]);
  expect([...database.kept.values()].map(({ size }) => size)).toEqual([0]);
});
