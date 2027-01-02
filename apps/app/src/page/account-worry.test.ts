import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { noon } from '../../test/made-row.ts';
import { accountWorry } from './account-worry.ts';

const soon = noon + 3_600_000;
const plan: [string, object] = ['account', { id: 'plan', name: 'Work plan', type: 'subscription' }];
const using: [string, object] = ['account.using', { account: 'plan' }];
const stateOf = (more: object, account = 'plan'): [string, object] => [
  'account.state',
  { account, signedIn: true, readAt: noon, ...more },
];

test.each([
  [
    { outUntil: soon, out: { why: 'limit', resets: soon } },
    'Account used up, back at 13:00',
    'Its account is used up. It can be used again at 13:00.',
  ],
  [
    { outUntil: soon },
    'Account used up, back at 13:00',
    'Its account is used up. It can be used again at 13:00.',
  ],
  [
    { outUntil: soon, out: { why: 'limit', resets: null } },
    'Account used up, tried again at 13:00',
    'Its account is used up. It can be tried again at 13:00.',
  ],
  [
    { outUntil: soon, out: { why: 'billing', resets: soon } },
    'Payment refused, tried again at 13:00',
    'The payment for its account was refused. It can be tried again at 13:00.',
  ],
  [
    { signedIn: false },
    'Its box is signed out of Claude Code',
    'Claude Code is signed out here. Sign in on that computer itself.',
  ],
])('%j', (state, short, full) => {
  expect(accountWorry(boxValues(plan, using, stateOf(state)), box, noon)).toEqual({ short, full });
});

test('nothing is said of an account that can be used, or of none', () => {
  expect(accountWorry(boxValues(), box, noon)).toBeUndefined();
  expect(accountWorry(boxValues(using, stateOf({ outUntil: noon })), box, noon)).toBeUndefined();
  const other = stateOf({ signedIn: false }, 'other');
  expect(accountWorry(boxValues(using, stateOf({}), other), box, noon)).toBeUndefined();
});

test('the one that was picked counts before the one that was used last', () => {
  const picked: [string, object] = ['setting', { name: `box/${box}/current`, value: 'other' }];
  const other = stateOf({ signedIn: false }, 'other');
  expect(accountWorry(boxValues(using, stateOf({}), other, picked), box, noon)?.short).toContain(
    'signed out',
  );
});
