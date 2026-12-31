import { expect, test } from 'vitest';

import { boxUpdate } from './box-update.ts';

const session = `${'this-box'.padEnd(22, '_')}-one`;

test.each([
  { state: 'looking' },
  { state: 'waiting', version: '3.0.1', checkedAt: 5, sessions: [session], until: 9 },
  { state: 'failed', checkedAt: 5, passedOver: true, why: 'It is not signed.' },
  {
    state: 'updated',
    version: '3.0.1',
    passedOver: null,
    takenBack: null,
    sessions: null,
    until: null,
    why: null,
  },
  { state: 'taken_back', version: '3.0.1' },
  { state: 'found', version: '3.0.1', takenBack: true },
])('says how an update goes: $state', (value) => {
  expect(boxUpdate(value)).toBe(true);
});

test.each([
  [{}],
  [{ state: 'flying' }],
  [{ state: 'went_back' }],
  [null],
  [{ state: 'found', version: 'x'.repeat(65) }],
  [{ state: 'found', checkedAt: 'today' }],
  [{ state: 'found', passedOver: 'yes' }],
  [{ state: 'found', takenBack: 'yes' }],
  [{ state: 'waiting', sessions: ['no session'] }],
  [{ state: 'waiting', until: 'soon' }],
  [{ state: 'failed', why: 'x'.repeat(2001) }],
])('is none: %j', (value) => {
  expect(boxUpdate(value)).toBe(false);
});

test.each([
  'looking',
  'loading',
  'waiting',
  'restarting',
  'newest',
  'found',
  'updated',
  'placed',
  'taken_back',
  'failed',
])('`%s` alone says enough', (state) => {
  expect(boxUpdate({ state })).toBe(true);
});

test('`null` is as good as nothing in every field but the state', () => {
  const none = {
    version: null,
    checkedAt: null,
    passedOver: null,
    takenBack: null,
    sessions: null,
    until: null,
    why: null,
  };
  expect(boxUpdate({ state: 'found', ...none })).toBe(true);
  expect(boxUpdate(none)).toBe(false);
});
