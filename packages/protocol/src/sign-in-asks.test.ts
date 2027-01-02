import { expect, test } from 'vitest';

import { signInAsks } from './sign-in-asks.ts';

const { isLink, isCode, longest, params, results } = signInAsks;
const link = 'https://claude.ai/oauth/authorize?abc-DEF_1%20=&x';
const account = { id: 'o/a@example.invalid/subscription', name: 'a', type: 'subscription' };

test.each([
  link,
  'https://claude.com/oauth/authorize?a',
  'https://claude.ai/cai/oauth/authorize?a',
  'https://claude.com/cai/oauth/authorize?a=b&c=d',
])('takes a link to the page of Anthropic: %s', (one) => {
  expect(isLink(one)).toBe(true);
});

test.each([
  'http://claude.ai/oauth/authorize?a',
  'https://claude.ai.example.invalid/oauth/authorize?a',
  'https://example.invalid/oauth/authorize?a',
  'https://notclaude.ai/oauth/authorize?a',
  'https://www.claude.ai/oauth/authorize?a',
  'https://claude.ai:443/oauth/authorize?a',
  'https://claude.ai@example.invalid/oauth/authorize?a',
  'https://someone@claude.ai/oauth/authorize?a',
  'https://claude.ai\\@example.invalid/oauth/authorize?a',
  'https://claude.ai/oauth/authorize/more?a',
  'https://claude.ai/oauth/authorize/../../other?a',
  'https://claude.ai//oauth/authorize?a',
  'https://claude.ai/share/one?a',
  'https://claude.ai/oauth/authorize',
  'https://claude.ai/oauth/authorize?a b',
  'https://claude.ai/oauth/authorize?a\n',
  'https://claude.ai/oauth/authorize?é',
  'javascript:alert(1)//https://claude.ai/oauth/authorize?a',
  ' https://claude.ai/oauth/authorize?a',
  '',
  5,
])('takes no other link: %s', (one) => {
  expect(isLink(one)).toBe(false);
});

test('a code has two parts on one line', () => {
  expect(isCode('abc-1#def_2')).toBe(true);
  const bad = ['abc', 'abc#', '#def', 'a#b#c', 'a b#c', 'a#b\n', 'a\n#b', 'a#b\r', 'é#b', '', null];
  expect(bad.filter((one) => isCode(one))).toEqual([]);
});

test('neither is endless', () => {
  const start = 'https://claude.ai/oauth/authorize?';
  expect(isLink(start.padEnd(longest.link, 'x'))).toBe(true);
  expect(isLink(start.padEnd(longest.link + 1, 'x'))).toBe(false);
  expect(isCode('a#'.padEnd(longest.code, 'x'))).toBe(true);
  expect(isCode('a#'.padEnd(longest.code + 1, 'x'))).toBe(false);
});

test('an app gets no other link out of an answer', () => {
  const waits = { id: 's1', link, until: 1 };
  const bad = { ...waits, link: 'https://example.invalid/' };
  for (const method of ['signin.begin', 'signin.now'] as const) {
    expect(results[method](waits)).toBe(true);
    expect(results[method](bad)).toBe(false);
  }
});

test('there may be none now, which is no answer to a beginning', () => {
  expect(results['signin.now']({})).toBe(true);
  expect(results['signin.begin']({})).toBe(false);
});

test('what was typed comes to the box, which says that it is no code', () => {
  expect(params['signin.code']({ id: 's1', code: 'nonsense\n' })).toBe(true);
  expect(results['signin.code']({ account })).toBe(true);
  expect(results['signin.code']({})).toBe(false);
});
