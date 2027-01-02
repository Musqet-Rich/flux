import { expect, test } from 'vitest';

import type { BoxAccount, BoxAccounts } from './box-accounts.ts';
import { isSignedOut } from './is-signed-out.ts';

const account = (
  id: string,
  signedIn: boolean | null,
  type: BoxAccount['type'] = 'subscription',
): BoxAccount => ({
  id,
  name: id,
  type,
  state: signedIn === null ? undefined : { account: id, signedIn, readAt: 0 },
});
const of = (all: BoxAccount[], more: Partial<BoxAccounts> = {}): boolean =>
  isSignedOut({ picked: undefined, using: undefined, all, allowed: [], ...more });

test('it is the account a turn would use that counts', () => {
  const [inThere, out] = [account('in', true), account('out', false)];
  expect(of([inThere, out], { picked: out })).toBe(true);
  expect(of([inThere, out], { picked: inThere, using: out })).toBe(false);
  expect(of([inThere, out], { using: out })).toBe(true);
  expect(of([inThere, out])).toBe(false);
  expect(of([], { picked: account('new', null) })).toBe(false);
});

test('with none to use, a box is signed out if nothing at all is signed in', () => {
  expect(of([])).toBe(true);
  expect(of([account('out', false)])).toBe(true);
  expect(of([account('paid', true, 'api')])).toBe(false);
});

test('where something else was allowed to pay, and nobody ever signed in, it is not', () => {
  const key = {
    answer: 'use',
    name: 'ANTHROPIC_API_KEY',
    place: 'environment',
    from: 'environment',
  } as const;
  expect(of([], { allowed: [key] })).toBe(false);
  expect(of([account('out', false)], { allowed: [key] })).toBe(true);
});
