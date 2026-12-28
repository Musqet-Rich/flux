import { expect, test } from 'vitest';

import { doorMessage } from './door-message.ts';

test('claims its own types, well made or not, and no others', () => {
  const claimed = ['members', 'removed', 'refused', 'pair', 'not_paired'];
  expect(claimed.every((type) => doorMessage.claims(type))).toBe(true);
  expect(['hello', 'constructor', 5].some((type) => doorMessage.claims(type))).toBe(false);
});

test('a name or a sort that cannot be used is left out, and the rest stays', () => {
  const pair = { type: 'pair', proof: 'A'.repeat(43), reveal: 'A'.repeat(43), later: 1 };
  const longest = { ...pair, name: 'x'.repeat(200), as: 'app' };
  expect(doorMessage.read(longest)).toEqual(longest);
  for (const name of ['x'.repeat(201), '', null, 5]) {
    expect(doorMessage.read({ ...pair, name, as: 'app' })).toStrictEqual({ ...pair, as: 'app' });
    expect(doorMessage.read({ ...pair, name, as: 'screen' })).toStrictEqual(pair);
  }
  expect(doorMessage.read({ ...longest, as: 'screen' })).toStrictEqual({
    ...pair,
    name: longest.name,
  });
});

test('when a box first heard of members never costs the list', () => {
  const id = 'boxA-boxA_boxA-boxA_01';
  const list = { type: 'members', records: ['a'], more: true, later: 1 };
  for (const heard of [{}, { [id]: 0 }, { [id]: 8.64e15 }]) {
    expect(doorMessage.read({ ...list, heard })).toStrictEqual({ ...list, heard });
  }
  const senseless = [null, 5, [], { [id]: -1 }, { [id]: 8.64e15 + 1 }, { [id]: 1, short: 1 }];
  for (const heard of senseless) {
    expect(doorMessage.read({ ...list, heard })).toStrictEqual(list);
  }
  expect(doorMessage.read({ ...list, records: 'a', heard: null })).toBeUndefined();
});
