import { expect, test } from 'vitest';

import { boxUpdate } from './box-update.ts';

const session = `${'this-box'.padEnd(22, '_')}-one`;

test.each([
  { state: 'looking' },
  { state: 'waiting', version: '3.0.1', checkedAt: 5, sessions: [session], until: 9 },
  { state: 'failed', checkedAt: 5, passedOver: true, why: 'It is not signed.' },
  { state: 'updated', version: '3.0.1', passedOver: null, sessions: null, until: null, why: null },
])('says how an update goes: $state', (value) => {
  expect(boxUpdate(value)).toBe(true);
});

test.each([
  [{}],
  [{ state: 'flying' }],
  [{ state: 'found', version: 'x'.repeat(65) }],
  [{ state: 'found', checkedAt: 'today' }],
  [{ state: 'found', passedOver: 'yes' }],
  [{ state: 'waiting', sessions: ['no session'] }],
  [{ state: 'waiting', until: 'soon' }],
  [{ state: 'failed', why: 'x'.repeat(2001) }],
])('is none: %j', (value) => {
  expect(boxUpdate(value)).toBe(false);
});
