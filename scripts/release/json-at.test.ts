import { expect, test } from 'vitest';

import { jsonAt } from './json-at.ts';

test('it gives what is at the path, or nothing', () => {
  const from: unknown = { a: { b: [1, 2] } };
  expect(jsonAt(from, 'a', 'b')).toEqual([1, 2]);
  expect(jsonAt(from, 'a', 'c', 'd')).toBeUndefined();
  expect(jsonAt(null, 'a')).toBeUndefined();
  expect(jsonAt(from, 'constructor')).toBeUndefined();
});
