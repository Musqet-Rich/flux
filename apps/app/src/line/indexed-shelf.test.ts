import { keyPair } from '@flux/protocol';
import { expect, test } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { indexedShelf } from './indexed-shelf.ts';
import { KeepError } from './keep-error.ts';

const add =
  (one: string) =>
  (now: unknown): unknown => [...((now as string[] | undefined) ?? []), one];

test('keeps one value from one visit to the next', async () => {
  const { factory } = new HandIndexedDb();
  expect(await indexedShelf(factory).read()).toBeUndefined();
  expect(await indexedShelf(factory).change(add('a'))).toEqual(['a']);
  expect(await indexedShelf(factory).read()).toEqual(['a']);
});

test('two tabs that change it at one moment both get their way', async () => {
  const { factory } = new HandIndexedDb();
  const [one, two] = [indexedShelf(factory), indexedShelf(factory)];
  await Promise.all([one.change(add('a')), two.change(add('b')), one.change(add('c'))]);
  expect(await two.read()).toEqual(['a', 'b', 'c']);
});

test('leaves nothing open that could hold up another tab', async () => {
  const database = new HandIndexedDb();
  const shelf = indexedShelf(database.factory);
  await shelf.change(add('a'));
  await shelf.read();
  database.trouble = 'full';
  await expect(shelf.change(add('b'))).rejects.toThrow(KeepError);
  expect(database.open).toBe(0);
});

test.each(['throws', 'refuses', 'takes no key', 'full'] as const)(
  'a browser that %s says plainly that it cannot keep a key',
  async (trouble) => {
    const database = new HandIndexedDb();
    database.trouble = trouble;
    const error: unknown = await indexedShelf(database.factory)
      .change(add('a'))
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(KeepError);
    expect(error).toMatchObject({ code: 'no_storage' });
    expect(String(error)).toContain('does not let Flux keep its key');
    expect(String(error)).not.toContain('secret things');
    expect(error).not.toHaveProperty('cause');
    database.trouble = 'none';
    expect(await indexedShelf(database.factory).read()).toBeUndefined();
  },
);

test('what a browser cannot read now is not written over by what leaves it as it is', async () => {
  const database = new HandIndexedDb();
  const { privateKey } = await keyPair.make();
  const shelf = indexedShelf(database.factory);
  await shelf.change(() => ({ privateKey }));
  database.trouble = 'loses keys';
  expect(await shelf.change((now) => now)).toBeNull();
  database.trouble = 'none';
  expect(await shelf.read()).toHaveProperty('privateKey');
});

test('a browser without IndexedDB says so too', async () => {
  const { indexedDB } = globalThis as { indexedDB?: IDBFactory };
  await expect(indexedShelf(indexedDB).read()).rejects.toMatchObject({ code: 'no_storage' });
});
