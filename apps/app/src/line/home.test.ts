import { keyPair } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { MemoryShelf } from '../../test/memory-shelf.ts';
import type { Person } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { Own } from './home.ts';
import { Home } from './home.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ownOf = ({ pair }: Person, { id, pair: { publicKey: key } }: Person): Own => ({
  pair,
  relay: 'https://relay.invalid',
  box: { id, key },
});

const paired = async (): Promise<{ app: Person; box: Person; shelf: MemoryShelf; home: Home }> => {
  const [app, box] = await Promise.all([person(), person()]);
  const shelf = new MemoryShelf();
  const home = await Home.keep(shelf, ownOf(app, box));
  await home.take([add(box, 'full', box), add(app, 'app', box)], box.id);
  return { app, box, shelf, home };
};

const settled = async (shelf: MemoryShelf, changes: number): Promise<void> => {
  await vi.waitFor(() => {
    expect(shelf.changes).toBe(changes);
  });
};

test('nothing is kept before a pairing', async () => {
  expect(await Home.open(new MemoryShelf())).toBeUndefined();
});

test('after a new start it is all there', async () => {
  const { app, box, shelf, home } = await paired();
  const other = await person();
  await home.take([add(other, 'full', box)], box.id);
  home.used(other.id);
  await settled(shelf, 4);
  const again = await Home.open(shelf);
  expect(again?.id).toBe(app.id);
  expect(again?.own.pair.publicKey).toBe(app.pair.publicKey);
  expect(again?.boxes().map(({ id }) => id)).toEqual([other.id, box.id]);
  expect(again?.members.now()).toEqual(home.members.now());
  expect(again?.toPassOn()).toEqual(home.toPassOn());
});

test('the private key cannot be read out of what is kept', async () => {
  const { app, shelf } = await paired();
  const { pair } = shelf.value as Own;
  expect(pair.privateKey.extractable).toBe(false);
  await expect(crypto.subtle.exportKey('pkcs8', pair.privateKey)).rejects.toThrow('extractable');
  expect(await Home.makeKey()).toMatchObject({ privateKey: { extractable: false } });
  expect(app.id).toHaveLength(22);
});

test('a key that can be copied out is not kept', async () => {
  const [app, box, shelf] = [await person(), await person(), new MemoryShelf()];
  const pair = await keyPair.make({ copyable: true });
  await expect(Home.keep(shelf, ownOf({ ...app, pair }, box))).rejects.toMatchObject({
    code: 'no_key',
  });
  expect(shelf.value).toBeUndefined();
  shelf.value = { ...ownOf({ ...app, pair }, box), records: [], last: box.id, removedBy: [] };
  await expect(Home.open(shelf)).rejects.toMatchObject({ code: 'damaged' });
});

test('a browser that cannot make the key says so, and nothing weaker is tried', async () => {
  const generateKey = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error('NotSupportedError')),
  );
  vi.stubGlobal('crypto', { subtle: { generateKey } });
  await expect(Home.makeKey()).rejects.toMatchObject({ code: 'no_key' });
  expect(generateKey).toHaveBeenCalledTimes(1);
  vi.stubGlobal('crypto', {});
  await expect(Home.makeKey()).rejects.toThrow('cannot make the kind of key');
});

test('a browser that takes the key and loses it says so', async () => {
  const [app, box, shelf] = [await person(), await person(), new MemoryShelf()];
  shelf.change = () => {
    shelf.value = { ...ownOf(app, box), pair: { publicKey: app.pair.publicKey, privateKey: null } };
    return Promise.resolve();
  };
  // As Safari does.
  await expect(Home.keep(shelf, ownOf(app, box))).rejects.toMatchObject({ code: 'loses_key' });
});

test('asks the browser to keep the key for good, at the pairing only, and does not wait', async () => {
  const persist = vi.fn<() => Promise<boolean>>(() => new Promise(() => {}));
  vi.stubGlobal('navigator', { storage: { persist } });
  const { shelf } = await paired();
  await Home.open(shelf);
  expect(persist).toHaveBeenCalledTimes(1);

  // Whatever comes of it.
  persist.mockRejectedValue(new Error('no'));
  await paired();
  vi.stubGlobal('navigator', {});
  await paired();
  expect(persist).toHaveBeenCalledTimes(2);
});

test('of two tabs that pair at one moment the first one counts, for both', async () => {
  const [one, two, box] = await Promise.all([person(), person(), person()]);
  const shelf = new MemoryShelf();
  const homes = await Promise.all([one, two].map((app) => Home.keep(shelf, ownOf(app, box))));
  expect(homes.map(({ id }) => id)).toEqual([one.id, one.id]);
});

test('a new pairing takes the place of the old one, and nothing of that is left', async () => {
  const { app, box, shelf, home } = await paired();
  home.removed(box.id);
  const next = await person();
  const again = await Home.keep(shelf, ownOf(next, box), app.pair.publicKey);
  expect(again.id).toBe(next.id);
  expect(again.isRemoved()).toBe(false);
  expect(again.members.now()).toEqual([]);

  // A tab that still has the old key.
  home.used('x'.repeat(22));
  await home.take([remove(box)], box.id);
  await vi.waitFor(() => {
    expect(shelf.changes).toBeGreaterThanOrEqual(6);
  });
  expect((await Home.open(shelf))?.boxes()).toEqual(again.boxes());
});

test('what two tabs learn is kept from both', async () => {
  const { box, shelf, home } = await paired();
  const other = await Home.open(shelf);
  const [a, b] = await Promise.all([person(), person()]);
  await Promise.all([
    home.take([add(a, 'app', box)], box.id),
    other?.take([add(b, 'app', box)], box.id),
  ]);
  await settled(shelf, 4);
  const again = await Home.open(shelf);
  expect(again?.members.now().map(({ id }) => id)).toEqual(expect.arrayContaining([a.id, b.id]));
});

test('with a disk that is full it goes on with what it knows', async () => {
  const { box, shelf, home } = await paired();
  shelf.isBroken = true;
  await home.take([remove(await person()), add(await person(), 'full', box)], box.id);
  home.removed('x'.repeat(22));
  expect(home.boxes()).toHaveLength(2);
});

test.each([
  ['no key', { pair: undefined }],
  [
    'something that only looks like a key',
    {
      pair: {
        publicKey: 'A'.repeat(43),
        privateKey: { extractable: false, usages: ['deriveBits'] },
      },
    },
  ],
  ['a relay that is no text', { relay: 7 }],
  ['a box without a key', { box: { id: 'x'.repeat(22) } }],
  ['records that are none', { records: [{ text: 7, by: [] }] }],
  ['records from nobody', { records: [{ text: '{}' }] }],
  ['no order of its boxes', { turns: undefined }],
  ['an order that is none', { turns: 'x' }],
  ['no word on who removed it', { removedBy: [7] }],
])('what is kept with %s is damaged, and says to pair again', async (_, wrong) => {
  const { shelf } = await paired();
  shelf.value = { ...(shelf.value as object), ...wrong };
  await expect(Home.open(shelf)).rejects.toThrow('Pair this device again');
});

test('a key for something else is none', async () => {
  const { app, shelf } = await paired();
  const made = await crypto.subtle.generateKey('X25519', false, ['deriveKey']);
  const { privateKey } = made;
  const pair = { publicKey: app.pair.publicKey, privateKey };
  shelf.value = { ...(shelf.value as object), pair };
  await expect(Home.open(shelf)).rejects.toMatchObject({ code: 'damaged' });
});

test('the box of the pairing is used until a list names it', async () => {
  const { app, box, shelf } = await paired();
  const home = await Home.keep(shelf, ownOf(app, box), app.pair.publicKey);
  expect(home.boxes()).toEqual([{ id: box.id, key: box.pair.publicKey }]);
  const other = await person();
  await home.take([add(other, 'full', box)], box.id);
  expect(home.boxes().map(({ id }) => id)).toEqual([box.id, other.id]);
  await home.take([add(box, 'limited', other)], other.id);
  expect(home.boxes().map(({ id }) => id)).toEqual([other.id]);
});
