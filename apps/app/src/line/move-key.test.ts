import { expect, test } from 'vitest';

import { MemoryShelf } from '../../test/memory-shelf.ts';
import { add, person } from '../../test/scripted-box.ts';
import { heldAfter } from '../../test/worn-shelves.ts';
import { Home } from './home.ts';
import { makeKey } from './make-key.ts';
import { moveKey } from './move-key.ts';

interface Kept {
  pair: { privateKey?: CryptoKey; wrapped?: object };
}

// A browser that was paired while it lost keys, and has just been updated.
const updated = async () => {
  const [shelf, trial] = [new MemoryShelf(), new MemoryShelf()];
  shelf.losesKeys = true;
  trial.losesKeys = true;
  const [box, made] = await Promise.all([person(), makeKey(trial)]);
  const at = { id: box.id, key: box.pair.publicKey };
  const home = await Home.keep(shelf, { ...made, relay: 'https://relay.invalid', box: at });
  await home.take([add(box, 'full', box)], box.id);
  shelf.losesKeys = false;
  trial.losesKeys = false;
  const waysNow = (): string[] => Object.keys((shelf.value as Kept).pair).toSorted();
  return { shelf, trial, box, made, home, waysNow };
};

const plain = ['privateKey', 'publicKey'];
const wrapped = ['publicKey', 'wrapped'];
const both = ['privateKey', 'publicKey', 'wrapped'];

test('after an update the key is kept as it is, and the wrapped one is gone', async () => {
  const { shelf, trial, made, home, waysNow } = await updated();
  expect(waysNow()).toEqual(wrapped);
  await moveKey(shelf, trial);
  expect(waysNow()).toEqual(plain);
  const again = await Home.open(shelf);
  expect(again?.id).toBe(home.id);
  expect(again?.own.pair.publicKey).toBe(made.pair.publicKey);
  expect(again?.own.pair.privateKey.extractable).toBe(false);
  expect(again?.members.now()).toEqual(home.members.now());
  expect(trial.value).toBeUndefined();

  // From then on there is nothing to do.
  const { changes } = shelf;
  await moveKey(shelf, trial);
  expect(shelf.changes).toBe(changes);
});

test('while the browser still loses keys, nothing is put where the key is', async () => {
  const { shelf, trial, waysNow } = await updated();
  shelf.losesKeys = true;
  trial.losesKeys = true;
  const { changes } = shelf;
  await moveKey(shelf, trial);
  expect(shelf.changes).toBe(changes);
  expect(waysNow()).toEqual(wrapped);
  expect(await Home.open(shelf)).toBeDefined();
});

// It uses the two shelves seven times.
test.each([
  [0, wrapped],
  [1, wrapped],
  [2, wrapped],
  [3, wrapped],
  [4, wrapped],
  [5, both],
  [6, both],
  [7, plain],
])(
  'stopped after %i steps there is a key that works, and the next start goes on',
  async (steps, ways) => {
    const made = await updated();
    const { shelf, trial, home, waysNow } = made;
    const page = heldAfter(steps, made);
    await Promise.race([moveKey(page.shelf, page.trial), page.held]);
    expect(waysNow()).toEqual(ways);
    const again = await Home.open(shelf);
    expect(again?.id).toBe(home.id);
    expect(again?.members.now()).toEqual(home.members.now());

    await moveKey(shelf, trial);
    expect(waysNow()).toEqual(plain);
    expect((await Home.open(shelf))?.id).toBe(home.id);
  },
);

// One tab gets so far, then the other does all of it, and then the first goes on.
test.each([0, 1, 2, 3, 4, 5, 6])('two tabs at one moment, one after %i steps', async (steps) => {
  const made = await updated();
  const { shelf, trial, home, waysNow } = made;
  const tab = heldAfter(steps, made);
  const first = moveKey(tab.shelf, tab.trial);
  await tab.held;
  await moveKey(shelf, trial);
  expect((await Home.open(shelf))?.id).toBe(home.id);
  tab.letGo();
  await first;
  expect((await Home.open(shelf))?.id).toBe(home.id);
  expect(trial.value).toBeUndefined();
  await moveKey(shelf, trial);
  expect(waysNow()).toEqual(plain);
});

test('two tabs side by side, and one that learns something meanwhile', async () => {
  const { shelf, trial, box, home, waysNow } = await updated();
  const other = await person();
  await Promise.all([
    moveKey(shelf, trial),
    moveKey(shelf, trial),
    home.take([add(other, 'full', box)], box.id),
  ]);
  await moveKey(shelf, trial);
  expect(waysNow()).toEqual(plain);
  const again = await Home.open(shelf);
  expect(again?.id).toBe(home.id);
  expect(again?.boxes().map(({ id }) => id)).toEqual([box.id, other.id]);
});

test('a key that does not come back right is not relied on, and the wrapped one stays', async () => {
  const { shelf, trial, home, waysNow } = await updated();
  const { change } = shelf;
  const { pair } = await makeKey(trial);
  // Whatever is put there as it is, another comes back.
  const swaps = (value: unknown): unknown => {
    const { pair: kept, ...rest } = value as Kept;
    return { ...rest, pair: { ...kept, privateKey: pair.privateKey } };
  };
  shelf.change = (next) => change((now) => swaps(next(now)));
  await moveKey(shelf, trial);
  expect(waysNow()).toEqual(both);
  expect((await Home.open(shelf))?.id).toBe(home.id);
});

test.each([1, 4, 5, 6])('a new pairing after %i steps is left alone', async (steps) => {
  const made = await updated();
  const { shelf, box, home } = made;
  const page = heldAfter(steps, made);
  const moved = moveKey(page.shelf, page.trial);
  await page.held;
  const other = await makeKey(new MemoryShelf());
  const own = {
    ...other,
    relay: 'https://relay.invalid',
    box: { id: box.id, key: box.pair.publicKey },
  };
  await Home.keep(shelf, own, home.own.pair.publicKey);
  page.letGo();
  await moved;
  expect((await Home.open(shelf))?.own.pair.publicKey).toBe(other.pair.publicKey);
});

test('a full disk leaves all as it was', async () => {
  const { shelf, trial, waysNow } = await updated();
  trial.isBroken = true;
  await moveKey(shelf, trial);
  expect(waysNow()).toEqual(wrapped);
});
