import { expect, test } from 'vitest';

import { madeRow } from '../../test/made-row.ts';
import { placeKey } from './place-key.ts';

test('where the operator put it counts until it comes to stand so anew', () => {
  const row = madeRow('one', { order: 7, stamps: { order: 100 } });
  expect(placeKey(row, 99)).toBe(7);
  expect(placeKey(row, 100)).toBe(7);
  expect(placeKey(row, 101)).toBe(-101);
});

test('one that was not put anywhere goes by when it came to stand so', () => {
  expect(placeKey(madeRow('one'), 5)).toBe(-5);
  expect(placeKey(madeRow('one', { order: null, stamps: { order: 9 } }), 5)).toBe(-5);
});
