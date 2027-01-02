import type { SessionRow, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { madeInfo } from '../../test/made-offers.ts';
import { madeRow, madeState, noon } from '../../test/made-row.ts';
import type { Value } from '../connection/value-list.ts';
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

const outAlone = (out?: object): string | undefined => {
  const state = madeState({ run: 'waiting_for_account', why: 'no_account' });
  const values = boxValues(stateOf(plan, { outUntil: noon + 3_600_000, out }));
  return whyWaits(madeRow('one', { state }), values, noon, false)?.text;
};

test('a session that does not wait, or for something else, says nothing here', () => {
  expect(waits({ run: 'finished', why: 'no_agent' })).toBeUndefined();
  expect(waits({ run: 'needs_you', why: 'question' })).toBeUndefined();
});

test('no Claude Code on the box: install it, then start fluxd again', () => {
  const why = waits({ run: 'needs_you', why: 'no_agent' });
  expect(why?.text).toContain('Install it there, then start fluxd again.');
  // It looks for it only at its start.
  expect(why?.goOn).toBeUndefined();
});

test.each(['no_agent', 'unusable_agent', 'no_answer', 'sign_in'])('%s names the agent', (why) => {
  const row = (agent: string): SessionRow =>
    madeRow('one', { agent, state: madeState({ run: 'needs_you', why }) });
  expect(whyWaits(row('pi'), boxValues(), noon)?.text).toMatch(/\bPi on /u);
  expect(whyWaits(row('claude'), boxValues(), noon)?.text).toMatch(/\bClaude Code on /u);
});

test('nobody signed in: how to, and look again', () => {
  const nobody = { command: 'claude auth login', goOn: 'Look again' };
  expect(noAccount()).toMatchObject({ ...nobody, text: expect.stringContaining('not signed in') });
  expect(noAccount(['account', plan], stateOf(plan, { signedIn: false }))).toMatchObject(nobody);
  const picked = noAccount(['account', plan], ['account', key], stateOf(key), pick('plan'));
  expect(picked).toMatchObject({ ...nobody, text: expect.stringContaining('with Work plan') });
});

test('used up: until when, by the first that is back', () => {
  const [one, two] = [noon + 7_200_000, noon + 3_600_000];
  const up = noAccount(stateOf(plan, { outUntil: one }), stateOf(key, { outUntil: two }));
  expect(up).toEqual({
    text: 'The account is used up. It continues at 13:00.',
    goOn: 'Look again',
  });
  const over = noAccount(stateOf(plan, { outUntil: noon - 1 }), stateOf(key, { outUntil: two }));
  expect(over?.text).toContain('at 13:00.');
  const later = noAccount(stateOf(plan, { outUntil: noon + 72 * 3_600_000 }));
  expect(later?.text).toMatch(/It continues on [A-Z][a-z]+day at \d\d:\d\d\.$/u);
});

test.each([
  [{ why: 'limit', resets: noon + 3_600_000 }, 'The account is used up. It continues at 13:00.'],
  [{ why: 'limit', resets: null }, 'The account is used up. It tries again at 13:00.'],
  [{ why: 'billing' }, 'The payment for the account was refused. It tries again at 13:00.'],
  [{ why: 'rain' }, 'The account is used up. It continues at 13:00.'],
])('why it is out: %j', (out, text) => {
  expect(noAccount(stateOf(plan, { outUntil: noon + 3_600_000, out }))?.text).toBe(text);
});

test('with no message waiting it says what to press', () => {
  expect(outAlone()).toBe(
    'The account is used up, and can be used again at 13:00. Let it go on, and it does so then.',
  );
  expect(outAlone({ why: 'billing' })).toBe(
    'The payment for the account was refused. Let it go on, and it tries again at 13:00.',
  );
});

test('only an API account: that it costs, and that it is not used by itself', () => {
  const why = noAccount(['account', key], stateOf(key));
  expect(why?.accounts?.map(({ name, type }) => [name, type])).toEqual([['Team key', 'api']]);
  expect(why?.text).toContain('not used unless you pick it');
  expect(why?.command).toBeUndefined();
});

test('anything else still says something', () => {
  expect(noAccount(['account', plan], stateOf(plan))?.text).toContain('No account can be used');
});

test('a box that was away: since when, and what comes if it goes on', () => {
  const state = madeState({ run: 'needs_you', why: 'away', awaySince: noon });
  const said = (hasQueue: boolean): string | undefined =>
    whyWaits(madeRow('one', { state }), boxValues(), noon, hasQueue)?.text;
  expect(said(true)).toMatch(/was away since \d+ \w+ at 12:00\. Go on\? .*what waits below/u);
  expect(said(false)).toContain('looks first how far it came');
});

test.each([
  ['failed', 'failed', 'Try again'],
  ['cut', 'cut off', 'Go on'],
  ['away', 'was away. Go on?', 'Go on'],
  ['held', 'held here', 'Go on'],
  ['worktree_failed', 'worktree', 'Try again'],
  ['context_full', 'context is full', 'Try again'],
  ['sign_in', 'needs your yes or no', 'Look again'],
  ['no_answer', 'does not say which account', 'Look again'],
  ['no_answer', 'its sign-in may have ended, or cannot be read', 'Look again'],
  ['unusable_agent', 'cannot be used. Mend it there', 'Look again'],
  ['service', 'tries again by itself', undefined],
  ['from_later', 'a reason this app does not know', undefined],
  ['constructor', 'a reason this app does not know', undefined],
])('%s is said in words, with what helps', (why, text, goOn) => {
  const said = waits({ run: 'needs_you', why });
  expect(said?.text).toContain(text);
  expect(said?.goOn).toBe(goOn);
});

test('of an agent that cannot be used it is said what helps, whichever it is', () => {
  const state = madeState({ run: 'needs_you', why: 'unusable_agent' });
  for (const [agent, name] of [
    ['claude', 'Claude Code'],
    ['pi', 'Pi'],
  ] as const) {
    const said = whyWaits(madeRow('one', { state, agent }), boxValues(), noon);
    expect(said?.text).toContain(`${name} on `);
    expect(said?.text).toContain('or update it if it is too old. Then tap "Look again"');
    expect(said?.goOn).toBe('Look again');
  }
});

test('what is wrong with an agent is said as its box has it now', () => {
  const state = madeState({ run: 'needs_you', why: 'unusable_agent' });
  const agent = { id: 'claude', models: [], trouble: 'Claude Code 2.0.1 is too old.' };
  const text = (values: readonly Value[]): string | undefined =>
    whyWaits(madeRow('one', { state }), values, noon)?.text;
  expect(text(boxValues(['box.info', madeInfo('Harbour', [agent])]))).toContain(
    'cannot be used. Claude Code 2.0.1 is too old. Mend it there, or update it',
  );
  const other = { ...agent, id: 'pi' };
  expect(text(boxValues(['box.info', madeInfo('Harbour', [other])]))).not.toContain(
    'too old. Mend',
  );
});

test('a state without a reason says so too', () => {
  expect(waits({ run: 'waiting_for_account', why: null })?.text).toContain('waits for an account');
});

test('its box is there by its name', () => {
  const said = waits({ run: 'needs_you', why: 'no_answer' }, ['box.info', { name: 'attic' }]);
  expect(said?.text).toContain('Claude Code on attic');
});

test('signed in to another account: which was meant, and the others to pick from', () => {
  const values: [string, object][] = [
    ['account', plan],
    ['account', key],
    stateOf(plan),
    stateOf(key),
    stateOf({ id: 'gone' }, { signedIn: false }),
    ['account.using', { account: 'plan' }],
  ];
  const state = { run: 'needs_you', why: 'other_account' } as const;
  const said = waits(state, ...values);
  expect(said?.text).toContain(
    'not signed in to the subscription Work plan, but to another account',
  );
  expect(said?.accounts?.map(({ id }) => id)).toEqual(['key']);
  expect(waits(state, ...values, pick('key'))?.accounts?.map(({ id }) => id)).toEqual(['plan']);
  expect(waits(state)?.accounts).toEqual([]);
  expect(said?.text).not.toContain('the same name');
});

test('another account of the same name and type is said to be that', () => {
  const twin = { ...plan, id: 'twin' };
  const said = waits(
    { run: 'needs_you', why: 'other_account' },
    ['account', plan],
    ['account', twin],
    stateOf(twin),
    ['account.using', { account: 'plan' }],
  );
  expect(said?.text).toContain('It has the same name, as when one person is in two organisations.');
});

const empty = (why: string, ...all: [string, object][]): WhyWaits | undefined => {
  const state = madeState({ run: 'waiting_for_account', why });
  return whyWaits(madeRow('one', { state }), boxValues(...all), noon, false);
};

// As once the operator took the "carry on" of the box out of the queue.
test('with nothing in the queue nothing goes on by itself, so there is a button for it', () => {
  expect(empty('service')).toMatchObject({ goOn: 'Go on' });
  const up = empty('no_account', stateOf(plan, { outUntil: noon + 3_600_000 }));
  expect(up).toMatchObject({ goOn: 'Go on', text: expect.stringContaining('Let it go on') });
  expect(empty('sign_in')?.text).toContain('after your answer');
});

test('that it looks first is said only if it is told to', () => {
  expect(empty('cut')?.text).toContain('it looks first');
  expect(waits({ run: 'needs_you', why: 'cut' })?.text).toContain('is not told to look first');
});

test('a key that ran out is no account that could be picked, or be signed in', () => {
  const ran = stateOf({ id: `${box}.found` });
  expect(waits({ run: 'needs_you', why: 'other_account' }, ran)?.accounts).toEqual([]);
  expect(noAccount(ran)?.command).toBe('claude auth login');
});
