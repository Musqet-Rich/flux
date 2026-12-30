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

test('nothing is said of a session that has used nothing', () => {
  expect(costText({ dollars: null, unpriced: [] })).toBeUndefined();
});
