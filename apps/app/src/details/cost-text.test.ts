import { expect, test } from 'vitest';

import { costText } from './cost-text.ts';

test.each([
  [1234.5, [], '$1,234.50 at API prices'],
  [0.004, [], 'Less than $0.01 at API prices'],
  [0, [], '$0.00 at API prices'],
  [null, ['odd'], 'Price unknown'],
  [1, ['odd', 'new'], '$1.00 at API prices, and more for odd, new: price unknown'],
])('%j dollars and no price for %j', (dollars, unpriced, text) => {
  expect(costText({ dollars, unpriced })).toBe(text);
});

test.each([
  [1.5, [], 'At least $1.50 at API prices'],
  [0.004, [], 'Not known'],
  [0, ['odd'], 'Price unknown'],
  [0.005, [], 'At least $0.01 at API prices'],
  [1.5, ['odd'], 'At least $1.50 at API prices, and more for odd: price unknown'],
  [null, ['odd'], 'Price unknown'],
  [null, [], 'Not known'],
])('%j dollars and no price for %j, with a turn that did not say', (dollars, unpriced, text) => {
  expect(costText({ dollars, unpriced, partial: true })).toBe(text);
});

test('nothing is said of a session that has used nothing', () => {
  expect(costText({ dollars: null, unpriced: [] })).toBeUndefined();
});
