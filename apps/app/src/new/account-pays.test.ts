import { expect, test } from 'vitest';

import { accountPays } from './account-pays.ts';

// A type that this app does not know leaves the account without one.
test.each([
  ['subscription', 'A subscription. It does not cost per use.'],
  ['api', 'An API account. It costs per use.'],
  [undefined, 'This app does not know who pays for it.'],
] as const)('who pays for an account of type %s', (type, text) => {
  expect(accountPays(type)).toBe(text);
});
