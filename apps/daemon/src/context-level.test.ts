import { expect, test } from 'vitest';

import { contextLevel } from './context-level.ts';

const t = contextLevel.defaults;

test.each([
  [null, null, 'ok'],
  [150_000, null, 'ok'],
  [150_001, null, 'high'],
  [300_001, null, 'red'],
  // A 200k window caps high at 150k and red at 180k; a 1M window caps nothing here.
  [180_001, 200_000, 'red'],
  [180_000, 200_000, 'high'],
  [310_000, 1_000_000, 'red'],
] as const)('%s tokens with window %s is %s', (tokens, window, level) => {
  expect(contextLevel.of(tokens, t, window)).toBe(level);
});

// One level at a time, each only by a size at least 20% under the threshold lowered from.
test.each([
  ['red', 240_001, 'red'],
  ['red', 240_000, 'high'],
  ['red', 120_000, 'ok'],
  ['high', 120_001, 'high'],
  ['high', 120_000, 'ok'],
  ['ok', 10, 'ok'],
] as const)('%s lowered by %s is %s', (from, tokens, to) => {
  expect(contextLevel.lowered(from, tokens, t, null)).toBe(to);
});

test('levels order, and only the three known values are levels', () => {
  expect(contextLevel.max('high', 'red')).toBe('red');
  expect(contextLevel.min('high', 'red')).toBe('high');
  expect(contextLevel.isLevel('high')).toBe(true);
  expect(contextLevel.isLevel('amber')).toBe(false);
});
