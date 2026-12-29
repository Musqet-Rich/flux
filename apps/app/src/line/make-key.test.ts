import { keyPair } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { MemoryShelf } from '../../test/memory-shelf.ts';
import { person } from '../../test/scripted-box.ts';
import { Home } from './home.ts';
import { makeKey } from './make-key.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const inWebkit = (): MemoryShelf => {
  const shelf = new MemoryShelf();
  shelf.losesKeys = true;
  return shelf;
};

test('a browser that gives the key back keeps it as it is', async () => {
  const [trial, generateKey] = [new MemoryShelf(), vi.spyOn(crypto.subtle, 'generateKey')];
  const { pair, stored } = await makeKey(trial);
  expect(stored).toBe(pair);
  expect(pair.privateKey.extractable).toBe(false);
  // No key that can be copied out was ever made.
  expect(generateKey.mock.calls.map(([, extractable]) => extractable)).not.toContain(true);
  expect(trial.value).toBeUndefined();
});

test('one that loses it keeps it wrapped, and nothing there can be copied out', async () => {
  const [shelf, trial, box] = [inWebkit(), inWebkit(), await person()];
  const { subtle } = crypto;
  const [exported, unwrapped] = [vi.spyOn(subtle, 'exportKey'), vi.spyOn(subtle, 'unwrapKey')];
  const { pair, stored } = await makeKey(trial);
  expect(pair.privateKey.extractable).toBe(false);
  await expect(subtle.exportKey('pkcs8', pair.privateKey)).rejects.toThrow('extractable');
  const { wrapped, ...rest } = stored;
  expect(rest).toEqual({ publicKey: pair.publicKey });
  expect(wrapped?.key).toMatchObject({ extractable: false, algorithm: { name: 'AES-GCM' } });
  expect(trial.value).toBeUndefined();

  const at = { id: box.id, key: box.pair.publicKey };
  await Home.keep(shelf, { pair, stored, relay: 'https://relay.invalid', box: at });
  const again = await Home.open(shelf);
  expect(again?.own.pair.publicKey).toBe(pair.publicKey);
  expect(again?.own.pair.privateKey.extractable).toBe(false);
  expect(again?.own).not.toHaveProperty('wrapped');
  // Public keys only, but for the try above. And what is unwrapped can never be copied out.
  expect(exported.mock.calls.filter(([format]) => format !== 'raw')).toHaveLength(1);
  expect(new Set(unwrapped.mock.calls.map((given) => given[5]))).toEqual(new Set([false]));
});

test('no two wrapped keys share a key or a nonce', async () => {
  const [one, two] = [await makeKey(inWebkit()), await makeKey(inWebkit())];
  expect(one.stored.wrapped?.iv).not.toEqual(two.stored.wrapped?.iv);
  expect(one.stored.wrapped?.iv).toHaveLength(12);
  expect(one.stored.wrapped?.key).not.toBe(two.stored.wrapped?.key);
});

test('a browser that cannot make the key says so, and nothing else is tried', async () => {
  const generateKey = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error('NotSupportedError')),
  );
  vi.stubGlobal('crypto', { subtle: { generateKey } });
  await expect(makeKey(new MemoryShelf())).rejects.toMatchObject({ code: 'no_key' });
  expect(generateKey).toHaveBeenCalledTimes(1);
  vi.stubGlobal('crypto', {});
  await expect(makeKey(new MemoryShelf())).rejects.toThrow('cannot make the kind of key');
});

test('one that loses either sort says so, and so does one that cannot wrap', async () => {
  const trial = inWebkit();
  trial.read = () => Promise.resolve(null);
  await expect(makeKey(trial)).rejects.toMatchObject({ code: 'loses_key' });
  expect(trial.value).toBeUndefined();
  vi.spyOn(crypto.subtle, 'wrapKey').mockRejectedValue(new Error('NotSupportedError'));
  await expect(makeKey(inWebkit())).rejects.toMatchObject({ code: 'loses_key' });
});

test('a key that comes back and is another, or does nothing, is lost', async () => {
  const trial = new MemoryShelf();
  const { change } = trial;
  const { privateKey } = await keyPair.make();
  // The first that is put there is swapped.
  trial.change = (next) => {
    trial.change = change;
    return change((now) => {
      const { id, pair } = next(now) as { id: string; pair: object };
      return { id, pair: { ...pair, privateKey } };
    });
  };
  expect((await makeKey(trial)).stored).toHaveProperty('wrapped');
});

test.each([false, true])(
  'two tabs that try at one moment do not mislead each other',
  async (loses) => {
    const trial = new MemoryShelf();
    trial.losesKeys = loses;
    const made = await Promise.all([makeKey(trial), makeKey(trial), makeKey(trial)]);
    expect(made.map(({ stored }) => 'wrapped' in stored)).toEqual([loses, loses, loses]);
    expect(trial.value).toBeUndefined();
  },
);

test('what another tab gets back says nothing about ours, and its try is left alone', async () => {
  const trial = inWebkit();
  const { read } = trial;
  const theirs = { id: 'theirs', pair: (await makeKey(inWebkit())).stored };
  trial.read = () => {
    trial.read = read;
    return Promise.resolve(theirs);
  };
  expect((await makeKey(trial)).stored).toHaveProperty('wrapped');

  trial.losesKeys = false;
  trial.read = async () => {
    const ours = await read();
    trial.value = theirs;
    return ours;
  };
  expect((await makeKey(trial)).stored).not.toHaveProperty('wrapped');
  expect(trial.value).toBe(theirs);
});

test('a key that was wrapped by one that can be copied out is none', async () => {
  const [shelf, box, made] = [inWebkit(), await person(), await makeKey(inWebkit())];
  const at = { id: box.id, key: box.pair.publicKey };
  await Home.keep(shelf, { ...made, relay: 'https://relay.invalid', box: at });
  const usages = ['wrapKey', 'unwrapKey'] as const;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, usages);
  const wrapped = { ...made.stored.wrapped, key };
  shelf.value = { ...(shelf.value as object), pair: { ...made.stored, wrapped } };
  // Refused before it is used.
  const unwrapKey = vi.spyOn(crypto.subtle, 'unwrapKey');
  await expect(Home.open(shelf)).rejects.toMatchObject({ code: 'damaged' });
  expect(unwrapKey).not.toHaveBeenCalled();
});
