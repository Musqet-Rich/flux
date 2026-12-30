import { expect, test } from 'vitest';

import { roleOf } from './role-of.ts';

test.each([
  [undefined, 'boss', undefined],
  [null, undefined, undefined],
  ['director', undefined, 'Lead'],
  ['boss', 'boss', 'Builder'],
  ['lead', 'boss', 'Builder'],
])('one that reports to %s, while %s is the Director', (reportsTo, director, words) => {
  expect(roleOf({ session: 'one', reportsTo }, director)).toBe(words);
});

test('the Director has a place of its own, so its row says nothing', () => {
  expect(roleOf({ session: 'boss' }, 'boss')).toBeUndefined();
});
