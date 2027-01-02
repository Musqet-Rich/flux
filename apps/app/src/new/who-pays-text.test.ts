import type { SignInAnswer } from '@flux/protocol';
import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { noon } from '../../test/made-row.ts';
import { boxAccounts } from './box-accounts.ts';
import { payerOf } from './payer-of.ts';
import { whoPaysText } from './who-pays-text.ts';

const other = 'box-box-box-box-box-02';
const linesOf = (...all: [string, object][]) =>
  whoPaysText(boxAccounts(boxValues(...all), box), noon);
const textOf = (...all: [string, object][]): string | undefined => linesOf(...all)[0]?.text;

const plan = { id: 'plan', name: 'Work plan', type: 'subscription' };
const home = { id: 'home', name: 'Home plan', type: 'subscription' };
const key = { id: 'key', name: 'Team key', type: 'api' };
const isIn = (account: { id: string }, more: object = {}): [string, object] => [
  'account.state',
  { account: account.id, signedIn: true, readAt: noon, ...more },
];
const picked = (value: string, of = box): [string, object] => [
  'setting',
  { name: `box/${of}/current`, value },
];
const allowed = (answer: Partial<SignInAnswer>): [string, object] => [
  'setting',
  {
    name: `box/${box}/sign-in/abc`,
    value: {
      answer: 'use',
      name: 'ANTHROPIC_API_KEY',
      place: '~/.claude',
      from: 'user',
      ...answer,
    },
  },
];
const unsaid =
  'This box has not said yet which Claude sign-in it uses. If that costs per use, it asks you first.';

test('a box that has said nothing asks before anything costs, and that is said only then', () => {
  expect(linesOf()).toEqual([{ text: unsaid, costs: false }]);
  expect(textOf(['account', plan], picked('plan'))).toBe('Uses the subscription Work plan.');
  // What is picked for another box is nothing to this one.
  expect(textOf(['account', key], picked('key', other))).toBe(unsaid);
});

test('a picked account that costs per use stands out, and so does one of a kind nobody knows', () => {
  expect(linesOf(['account', key], picked('key'))).toEqual([
    { text: 'Uses the API account Team key. It costs per use.', costs: true },
  ]);
  const odd = { id: 'odd', name: 'Odd', type: 'team' };
  expect(linesOf(['account', odd], picked('odd'))[0]?.costs).toBe(true);
  expect(linesOf(picked('gone'))).toEqual([
    { text: 'Uses gone. This app does not know who pays for it.', costs: true },
  ]);
});

test('signed out and used up are said of the one that is picked', () => {
  const out = isIn(plan, { signedIn: false });
  expect(textOf(['account', plan], picked('plan'), out)).toContain('so your message will wait.');
  const accounts = boxAccounts(boxValues(['account', plan], picked('plan'), out), box);
  expect(whoPaysText(accounts, noon, { isSending: false })[0]?.text).toBe(
    'Uses the subscription Work plan. It is signed out there.',
  );
  const used = isIn(plan, { outUntil: noon + 3_600_000 });
  expect(textOf(['account', plan], picked('plan'), used)).toContain('can go on at 13:00.');
  const refused = isIn(plan, { outUntil: noon + 3_600_000, out: { why: 'billing' } });
  expect(textOf(['account', plan], picked('plan'), refused)).toBe(
    'Uses the subscription Work plan. Its payment was refused, and can be tried again at 13:00.',
  );
  const over = isIn(plan, { outUntil: noon - 1 });
  expect(textOf(['account', plan], picked('plan'), over)).toBe('Uses the subscription Work plan.');
});

test('with none picked it is the subscription that was used last, or any that is signed in', () => {
  const both: [string, object][] = [['account', plan], ['account', home], isIn(plan), isIn(home)];
  expect(textOf(...both)).toBe('Uses one of its subscriptions: Work plan, Home plan.');
  expect(textOf(...both, ['account.using', { account: 'home' }])).toBe(
    'Uses the subscription Home plan.',
  );
  expect(textOf(['account', plan], isIn(plan))).toBe('Uses the subscription Work plan.');
});

test('an API account that nobody picked is not used without a question', () => {
  const only = textOf(['account', key], isIn(key), ['account.using', { account: 'key' }]);
  expect(only).toBe(
    'This box is signed in to the API account Team key, which costs per use. It asks you before it uses that.',
  );
});

test('what was allowed in place of the account is said too, with who pays', () => {
  const [, line] = linesOf(allowed({}));
  expect(line).toEqual({
    text: 'If ANTHROPIC_API_KEY is still set in ~/.claude, it is used instead, as you allowed. It costs per use.',
    costs: true,
  });
  const address = { origin: 'https://proxy.example', hasPath: false, hash: 'A'.repeat(43) };
  const [, to] = linesOf(allowed({ name: 'ANTHROPIC_BASE_URL', address }));
  expect(to?.costs).toBe(false);
  expect(to?.text).toContain('as you allowed: https://proxy.example.');
  expect(linesOf(allowed({ answer: 'picked' }))).toHaveLength(1);
});

test.each([
  ['ANTHROPIC_API_KEY', undefined, 'api'],
  ['apiKeyHelper', undefined, 'api'],
  ['CLAUDE_CODE_USE_BEDROCK', undefined, 'cloud'],
  ['ANTHROPIC_AUTH_TOKEN', undefined, 'unknown'],
  ['ANTHROPIC_CUSTOM_HEADERS', true, 'unknown'],
  ['ANTHROPIC_CUSTOM_HEADERS', false, 'account'],
])(
  'who pays for %s is known by the name (it carries a sign-in: %s)',
  (name, carriesSignIn, payer) => {
    expect(payerOf({ name, address: null, carriesSignIn })).toBe(payer);
  },
);

test('what another box says of its accounts is nothing to this one', () => {
  const [mine, theirs] = [boxValues(['account', plan]), boxValues(isIn(plan))];
  const using = boxValues(['account.using', { account: 'plan' }]);
  const all = [...theirs, ...using].map((one) => Object.assign(one, { box: other }));
  expect(whoPaysText(boxAccounts([...mine, ...all], box), noon)[0]?.text).toBe(unsaid);
});

test('one that is signed out is not named as the one that pays', () => {
  expect(textOf(['account', plan], isIn(plan, { signedIn: false }))).toBe(unsaid);
});

test('once it is picked again, that it ran out before is not said, and a new refusal is', () => {
  const used = isIn(plan, { outUntil: noon + 3_600_000 });
  expect(textOf(['account', plan], used, picked('plan'))).toBe('Uses the subscription Work plan.');
  expect(textOf(['account', plan], picked('plan'), used)).toContain('It is used up');
  // The pick of one says nothing of another.
  const last: [string, object] = ['account.using', { account: 'plan' }];
  expect(textOf(['account', plan], used, picked('home', other), last)).toContain('It is used up');
});

test.each([
  ['ANTHROPIC_API_KEY', 'it is used instead, as you allowed. It costs per use.'],
  ['CLAUDE_CODE_USE_BEDROCK', 'it is used instead, as you allowed. Your cloud provider'],
  ['ANTHROPIC_MODEL', 'it counts too, as you allowed. This app does not know who pays'],
])('of an allowed %s it is said what is known of it', (name, text) => {
  expect(linesOf(allowed({ name }))[1]?.text).toContain(text);
});

test('picking one account does not wipe that another ran out', () => {
  const outUntil = noon + 3_600_000;
  const { all } = boxAccounts(boxValues(isIn(plan, { outUntil }), picked('home')), box);
  expect(all[0]?.state?.outUntil).toBe(outUntil);
});

test('a sign-in whose time is over is said, as the box may not know it yet', () => {
  const ended = { signInEnds: noon };
  expect(textOf(['account', plan], isIn(plan, ended))).toBe(
    'Uses the subscription Work plan. Its sign-in may have ended.',
  );
  expect(textOf(['account', plan], isIn(plan, { signInEnds: noon + 1 }))).toBe(
    'Uses the subscription Work plan.',
  );
  expect(textOf(['account', plan], ['account', home], isIn(plan), isIn(home, ended))).toBe(
    'Uses one of its subscriptions: Work plan, Home plan. The sign-in to Home plan may have ended.',
  );
});
