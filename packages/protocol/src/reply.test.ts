import { expect, test } from 'vitest';

import { message } from './message.ts';

const entry = { log: 'boxA-boxA_boxA-boxA_01.run1', seq: 7 };
const isGood = (reply: unknown): boolean => message({ text: 'Yes', reply });

test('a message may name the one it answers', () => {
  expect([undefined, null, { entry }].map((one) => isGood(one))).toEqual([true, true, true]);
  for (const from of ['agent', 'operator', 'session:boxA-boxA_boxA-boxA_01-s1']) {
    expect(isGood({ entry, from, text: 'Shall I?', isCut: false })).toBe(true);
  }
  expect(isGood({ entry, from: null, text: null, isCut: null })).toBe(true);
});

test('a later 3.x may say more of it', () => {
  expect(isGood({ entry, more: 1 })).toBe(true);
  // Or the whole message would be gone here, and not only who is quoted.
  expect(isGood({ entry, from: 'flux', text: 'Shall I?' })).toBe(true);
});

test('there has to be something to answer', () => {
  expect(message({ text: '', reply: { entry } })).toBe(false);
});

test.each([
  ['no record', 'm1'],
  ['no entry', {}],
  ['an entry that is only a number', { entry: 7 }],
  ['no such log', { entry: { ...entry, log: 'x' } }],
  ['a number below the first', { entry: { ...entry, seq: 0 } }],
  ['a number with a part', { entry: { ...entry, seq: 1.5 } }],
  ['a number too large to hold', { entry: { ...entry, seq: 1e300 } }],
  ['a number as text', { entry: { ...entry, seq: '7' } }],
  ['a sender that is no text', { entry, from: 5 }],
  ['a sender without a name', { entry, from: '' }],
  ['a sender that is a whole text', { entry, from: 'x'.repeat(301) }],
  ['words that are no text', { entry, text: ['Shall I?'] }],
  ['a yes that is a word', { entry, isCut: 'yes' }],
])('refuses %s', (_, reply) => {
  expect(isGood(reply)).toBe(false);
});
