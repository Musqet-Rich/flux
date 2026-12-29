import { expect, test } from 'vitest';

import { inParts } from './in-parts.ts';

test('nothing is one empty part', () => {
  expect(inParts([])).toEqual([[]]);
});

test('a part has 256 KB as JSON, in the order of the list', () => {
  // With its quotes and a comma, each takes a quarter of a part.
  const quarter = 'é'.repeat(262_144 / 8 - 2);
  const items = [1, 2, 3, 4, 5].map((at) => `${quarter}${at}`);
  expect(inParts(items)).toEqual([items.slice(0, 4), items.slice(4)]);
});

test('one that is larger is a part of its own, and none is empty', () => {
  const large = 'x'.repeat(300_000);
  expect(inParts([large, 'a', large, 'b'])).toEqual([[large], ['a'], [large], ['b']]);
});
