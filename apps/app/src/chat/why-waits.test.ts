import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { madeRow, madeState, noon } from '../../test/made-row.ts';
import type { WhyWaits } from './why-waits.ts';
import { whyWaits } from './why-waits.ts';

const waits = (state: Partial<SessionState>, ...all: [string, object][]): WhyWaits | undefined => {
  return whyWaits(madeRow('one', { state: madeState(state) }), boxValues(...all), noon);
};
const noAccount = (...all: [string, object][]): WhyWaits | undefined =>
  waits({ run: 'waiting_for_account', why: 'no_account' }, ...all);
const plan = { id: 'plan', name: 'Work plan', type: 'subscription' };
const key = { id: 'key', name: 'Team key', type: 'api' };
const stateOf = (account: { id: string }, more: object = {}): [string, object] => [
  'account.state',
  { account: account.id, signedIn: true, readAt: noon, ...more },
];
const pick = (value: string): [string, object] => [
  'setting',
  { name: `box/${box}/current`, value },
];

test('a session that does not wait, or for something else, says nothing here', () => {
  expect(waits({ run: 'finished', why: 'no_agent' })).toBeUndefined();
  expect(waits({ run: 'needs_you', why: 'question' })).toBeUndefined();
});

test('no Claude Code on the box: install it, then start fluxd again', () => {
  const why = waits({ run: 'needs_you', why: 'no_agent' });
  expect(why?.text).toContain('Install it there, then start fluxd again.');
  // It looks for it only at its start.
  expect(why?.canLook).toBe(false);
});

test('nobody signed in: how to, and look again', () => {
  const nobody = { command: 'claude auth login', canLook: true };
  expect(noAccount()).toMatchObject({ ...nobody, text: expect.stringContaining('not signed in') });
  expect(noAccount(['account', plan], stateOf(plan, { signedIn: false }))).toMatchObject(nobody);
  const picked = noAccount(['account', plan], ['account', key], stateOf(key), pick('plan'));
  expect(picked).toMatchObject({ ...nobody, text: expect.stringContaining('with Work plan') });
});

test('used up: until when, by the first that is back', () => {
  const [one, two] = [noon + 7_200_000, noon + 3_600_000];
  const up = noAccount(stateOf(plan, { outUntil: one }), stateOf(key, { outUntil: two }));
  expect(up).toEqual({ text: 'The account is used up. It goes on at 13:00.', canLook: true });
});

test('only an API account: that it costs, and that it is not used by itself', () => {
  const why = noAccount(['account', key], stateOf(key));
  expect(why?.text).toContain('the API account Team key only, and that costs per use.');
  expect(why?.text).toContain('not used unless you pick it');
  expect(why?.command).toBeUndefined();
});

test('anything else still says something', () => {
  expect(noAccount(['account', plan], stateOf(plan))?.text).toContain('No account can be used');
});
