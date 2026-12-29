import { afterEach, expect, test, vi } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { indexedTrial } from './indexed-trial.ts';

afterEach(() => {
  vi.useRealTimers();
});

const triesOf = ({ kept }: HandIndexedDb): unknown[] => [
  ...(kept.get('flux.trial')?.values() ?? []),
];

test('tries that run at one moment each get back their own, and nothing is left', async () => {
  const database = new HandIndexedDb();
  const seen: number[] = [];
  const tries = [1, 2, 3, 4].map(async (one) => {
    const back = await indexedTrial(database.factory)(one);
    seen.push(triesOf(database).length);
    return back;
  });
  expect(await Promise.all(tries)).toEqual([1, 2, 3, 4]);
  // They did run side by side.
  expect(Math.max(...seen)).toBeGreaterThan(0);
  expect(triesOf(database)).toEqual([]);
  expect(database.open).toBe(0);
  expect([...database.kept.keys()]).toEqual(['flux.trial']);
});

test('what a closed page has left goes with the next try, and one that still runs stays', async () => {
  const now = 1_800_000_000_000;
  vi.useFakeTimers({ now, toFake: ['Date'] });
  const database = new HandIndexedDb();
  await indexedTrial(database.factory)('one');
  const places = database.kept.get('flux.trial');
  places?.set(`${now - 61_000} a`, 'left');
  places?.set(`${now + 61_000} b`, 'left, by a clock that was wrong');
  places?.set('home', 'left by who knows whom');
  places?.set(`${now - 59_000} c`, 'runs');
  await indexedTrial(database.factory)('two');
  expect(triesOf(database)).toEqual(['runs']);
});

test.each(['throws', 'refuses', 'takes no key', 'full'] as const)(
  'a try in a browser that %s fails plainly',
  async (trouble) => {
    const database = new HandIndexedDb();
    database.trouble = trouble;
    await expect(indexedTrial(database.factory)('a key')).rejects.toMatchObject({
      code: 'no_storage',
    });
    expect(database.open).toBe(0);
  },
);

test('a try that worked counts, also if it cannot be cleared away', async () => {
  const database = new HandIndexedDb();
  const { factory } = database;
  // It is opened to write, to read and to clear away.
  const open = (trouble: HandIndexedDb['trouble']) => (name: string) => {
    database.trouble = trouble;
    return factory.open(name, 1);
  };
  const opens = vi
    .fn<(name: string) => IDBOpenDBRequest>()
    .mockImplementationOnce(open('none'))
    .mockImplementationOnce(open('none'))
    .mockImplementationOnce(open('refuses'));
  expect(await indexedTrial({ open: opens } as unknown as IDBFactory)('a key')).toBe('a key');
  expect(opens).toHaveBeenCalledTimes(3);
  expect(triesOf(database)).toEqual(['a key']);
});
