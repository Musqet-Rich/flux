import { expect, test } from 'vitest';

import { accountAsks } from './account-asks.ts';

test('a box is asked to look with an object, and says an object, whatever is in them', () => {
  for (const side of [accountAsks.params, accountAsks.results]) {
    expect(side['account.look']({})).toBe(true);
    expect(side['account.look']({ later: 1 })).toBe(true);
    expect(side['account.look'](null)).toBe(false);
  }
});

test('a box says when it looked, that it could not tell, or neither', () => {
  const isLooked = accountAsks.results['account.look'];
  expect([{ at: 1000 }, { at: null }, {}].every((one) => isLooked(one))).toBe(true);
  expect(isLooked({ at: 'now' })).toBe(false);
});
