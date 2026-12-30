import { expect, test } from 'vitest';

import { piUsage } from './pi-usage.ts';

test('what each model used is counted together, until it is taken', () => {
  const usage = piUsage();
  const one = { input: 10, output: 5, cacheRead: 2, cacheWrite: 9, cacheWrite1h: 4 };
  usage.add('a/one', { ...one, cost: { total: 0.5 } });
  usage.add('a/one', { ...one, cost: { total: 0.25 } });
  usage.add('b/two', { input: 1, output: 1 });
  expect(usage.take()).toEqual([
    {
      model: 'a/one',
      input: 20,
      output: 10,
      cacheRead: 4,
      cacheWrite5m: 10,
      cacheWrite1h: 8,
      cost: 0.75,
    },
    { model: 'b/two', input: 1, output: 1 },
  ]);
  expect(usage.take()).toEqual([]);
});

test.each([
  ['nothing', undefined],
  ['an answer that never came', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }],
  ['no counts', { input: -1, output: 'many' }],
])('%s is no use', (_, told) => {
  const usage = piUsage();
  usage.add('a/one', told);
  expect(usage.take()).toEqual([]);
});

test('a cost of nothing is a price that nobody gave', () => {
  const usage = piUsage();
  usage.add('a/one', { input: 1, output: 1, cost: { total: 0 } });
  expect(usage.take()).toEqual([{ model: 'a/one', input: 1, output: 1 }]);
});
