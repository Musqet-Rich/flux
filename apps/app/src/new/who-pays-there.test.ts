import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { noon } from '../../test/made-row.ts';
import { whoPaysThere } from './who-pays-there.ts';

type Said = [kind: string, body: object];

const claude = { meant: 'claude', hasNone: false, trouble: undefined };
const there = (all: readonly Said[], tool: Parameters<typeof whoPaysThere>[0] = claude) =>
  whoPaysThere(tool, { box, name: 'Harbour', values: boxValues(...all) }, noon);

const account = (id: string, type: string): Said => ['account', { id, name: id, type }];
const state = (id: string, more: object = {}): Said => [
  'account.state',
  { account: id, signedIn: true, readAt: noon, ...more },
];
const pick = (id: string): Said => ['setting', { name: `box/${box}/current`, value: id }];
const using = (id: string): Said => ['account.using', { account: id }];
const allow = (name: string, more: object = {}): Said => [
  'setting',
  {
    name: `box/${box}/sign-in/abc`,
    value: { answer: 'use', name, place: '~/.claude', from: 'user', ...more },
  },
];
// A box has one state for each account.
const planIs = (more: object): Said[] => [account('plan', 'subscription'), state('plan', more)];
const plan = planIs({});
const home = [account('home', 'subscription'), state('home')];
const key = [account('key', 'api'), state('key')];
const address = { origin: 'https://proxy.example', hasPath: false, hash: 'A'.repeat(43) };

test.each<[string, Said[]]>([
  ['the only subscription', plan],
  ['a subscription that was picked', [...plan, ...key, pick('plan')]],
  ['the subscription that it used last', [...plan, ...home, using('plan')]],
  ['one of more subscriptions', [...plan, ...home]],
  ['a subscription beside an API account that nobody picked', [...plan, ...key]],
  ['one that was used up and is not any more', planIs({ outUntil: noon })],
  ['one whose sign-in ends later', planIs({ signInEnds: noon + 1 })],
  ['what was refused beside it', [...plan, allow('ANTHROPIC_API_KEY', { answer: 'picked' })]],
])('as usual: %s', (_, all) => {
  const { isUsual, lines } = there(all);
  expect(isUsual).toBe(true);
  expect(lines.filter(({ costs }) => costs)).toEqual([]);
});

test.each<[string, Said[]]>([
  ['not said yet', []],
  ['an account of which nothing was said', [account('plan', 'subscription'), pick('plan')]],
  ['one it used last of which nothing was said', [account('plan', 'subscription'), using('plan')]],
  ['an API account that was picked', [...key, pick('key')]],
  ['an API account that was picked beside a subscription', [...plan, ...key, pick('key')]],
  [
    'the one it used last signed out, beside another that is not',
    [...plan, account('home', 'subscription'), state('home', { signedIn: false }), using('home')],
  ],
  ['only an API account, that nobody picked', key],
  ['an account of a kind that is not known', [account('odd', 'team'), state('odd'), pick('odd')]],
  ['an account that is not known at all', [pick('gone')]],
  ['signed out, and picked', [...planIs({ signedIn: false }), pick('plan')]],
  ['signed out, and used last', [...planIs({ signedIn: false }), using('plan')]],
  ['a sign-in that has ended', planIs({ signInEnds: noon })],
  ['used up', planIs({ outUntil: noon + 1 })],
  [
    'one of more subscriptions used up',
    [...plan, account('home', 'subscription'), state('home', { outUntil: noon + 1 })],
  ],
  ['an API key that was allowed', [...plan, allow('ANTHROPIC_API_KEY')]],
  ['a cloud provider that was allowed', [...plan, allow('CLAUDE_CODE_USE_BEDROCK')]],
  ['something allowed that is not known', [...plan, allow('ANTHROPIC_MODEL')]],
  ['another address that was allowed', [...plan, allow('ANTHROPIC_BASE_URL', { address })]],
])('not as usual: %s', (_, all) => {
  const { isUsual, lines } = there(all);
  expect(isUsual).toBe(false);
  expect(lines.length).toBeGreaterThan(0);
});

test.each([
  ['another agent', { ...claude, meant: 'pi' }, 'It is not known who pays for Pi.'],
  ['no agent at all', { ...claude, hasNone: true }, 'Harbour has no coding tool that Flux can run'],
  ['one that cannot be used', { ...claude, trouble: 'It is too old.' }, 'It is too old.'],
])('not as usual, also beside a subscription: %s', (_, tool, text) => {
  const { isUsual, lines } = there(plan, tool);
  expect(isUsual).toBe(false);
  expect(lines[0]?.text).toContain(text);
});
