import { expect, test } from 'vitest';

import { doorMessage } from './door-message.ts';

test('claims its own types, well made or not, and no others', () => {
  const claimed = ['members', 'removed', 'refused', 'pair', 'not_paired'];
  expect(claimed.every((type) => doorMessage.claims(type))).toBe(true);
  expect(['hello', 'constructor', 5].some((type) => doorMessage.claims(type))).toBe(false);
});

test('a name has an end', () => {
  const pair = { type: 'pair', proof: 'A'.repeat(43) };
  expect(doorMessage.read({ ...pair, name: 'x'.repeat(200) })).toBeDefined();
  expect(doorMessage.read({ ...pair, name: 'x'.repeat(201) })).toBeUndefined();
  expect(doorMessage.read({ ...pair, name: 'x'.repeat(201), as: 'app' })).toBeUndefined();
});
