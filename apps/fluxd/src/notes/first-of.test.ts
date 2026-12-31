import { expect, test } from 'vitest';

import { firstOf } from './first-of.ts';

test.each([
  ['short', 10, 'short'],
  ['one\ntwo\nthree', 10, 'one\ntwo'],
  // A line that ends early would leave too little.
  ['a\nbcdefghijkl', 10, 'a\nbcdefghi'],
  ['abc😀', 4, 'abc'],
  ['abc😀', 5, 'abc😀'],
])('of %j the first %i are %j', (text, most, first) => {
  expect(firstOf(text, most)).toBe(first);
});
