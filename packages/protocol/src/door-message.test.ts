import { expect, test } from 'vitest';

import { doorMessage } from './door-message.ts';

test('claims its own types, well made or not, and no others', () => {
  const claimed = ['members', 'removed', 'refused', 'pair', 'not_paired'];
  expect(claimed.every((type) => doorMessage.claims(type))).toBe(true);
  expect(['hello', 'constructor', 5].some((type) => doorMessage.claims(type))).toBe(false);
});

test('a name has an end', () => {
  const pair = { type: 'pair', proof: 'A'.repeat(43) };
  expect(doorMessage.is({ ...pair, name: 'x'.repeat(200) })).toBe(true);
  expect(doorMessage.is({ ...pair, name: 'x'.repeat(201) })).toBe(false);
});
