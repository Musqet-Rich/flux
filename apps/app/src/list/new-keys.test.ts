import { expect, test } from 'vitest';

import { newKeys } from './new-keys.ts';

test('goes in the middle of its two neighbours, and well outside at an end', () => {
  expect(newKeys([10, 20, 30], 1)).toEqual([15]);
  expect(newKeys([10, 20, 30], 0)).toEqual([-990]);
  expect(newKeys([10, 20, 30], 3)).toEqual([1030]);
  expect(newKeys([], 0)).toEqual([-1000]);
});

test('between two with the same key the next one moves too, and only as many as have to', () => {
  // The new one, and the second of the two.
  expect(newKeys([10, 10, 40], 1)).toEqual([20, 30]);
  expect(newKeys([10, 10, 10, 50], 1)).toEqual([20, 30, 40]);
  expect(newKeys([10, 10], 1)).toEqual([1010, 2010]);
});

test('with no number left between two of them the next one moves too', () => {
  const low = -1_798_000_000_000;
  const next = low + 2 ** -12;
  // There is none in the middle of these: it would be one of the two.
  expect([low, next]).toContain((low + next) / 2);
  const keys = newKeys([low, next, low + 9], 1);
  expect(keys).toEqual([low + 3, low + 6]);
});

test('comes to an end whatever a box gives as numbers', () => {
  expect(newKeys([1e300, 1e300], 1)).toHaveLength(2);
});
