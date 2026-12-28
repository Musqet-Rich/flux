import { expect, test } from 'vitest';

import { signIn } from './sign-in.ts';

const found = {
  id: 'h1',
  name: 'ANTHROPIC_BASE_URL',
  place: 'example.com/team/web .claude/settings.json',
  from: 'repo',
};
const answer = { answer: 'use', name: found.name, place: found.place, from: found.from };
const address = { origin: 'https://gateway.example.com', hasPath: true, hash: 'A'.repeat(43) };

test.each([
  'https://gateway.example.com',
  'https://gateway.example.com:8443',
  'http://127.0.0.1:4000',
  'http://[2001:db8::1]:4000',
  'https://xn--exmple-4nf.com',
])('an origin: %s', (origin) => {
  expect(signIn.isFoundList([{ ...found, address: { ...address, origin } }])).toBe(true);
  expect(signIn.isAnswer({ ...answer, address: { ...address, origin } })).toBe(true);
});

test.each([
  'https://gateway.example.com/',
  'https://gateway.example.com/v1',
  'https://user@example.com',
  'https://user:word@example.com',
  'https:///user:word@example.com',
  'https://example.com?token=1',
  'https://example.com?',
  'https://example.com#token',
  'https://example.com\n',
  'https://example.com:443',
  'https://ex\u0430mple.com',
  'https://example.com:99999',
  'https://',
  'example.com',
  'ws://example.com',
  'file:///etc/hosts',
  '',
  5,
])('no origin: %j', (origin) => {
  expect(signIn.isFoundList([{ ...found, address: { ...address, origin } }])).toBe(false);
  expect(signIn.isAnswer({ ...answer, address: { ...address, origin } })).toBe(false);
});

test('an address that cannot be agreed to is found without a hash, and no answer takes it', () => {
  for (const barred of [
    { ...address, hash: null },
    { origin: null, hasPath: false, hash: null },
  ]) {
    expect(signIn.isFoundList([{ ...found, address: barred }])).toBe(true);
    expect(signIn.isAnswer({ ...answer, address: barred })).toBe(false);
  }
});

test('an address says all three, and never comes as text', () => {
  for (const wrong of [
    'https://gateway.example.com',
    { origin: address.origin, hasPath: true },
    { origin: address.origin, hash: address.hash },
    { hasPath: true, hash: address.hash },
    { ...address, hash: 'short' },
  ]) {
    expect(signIn.isFoundList([{ ...found, address: wrong }])).toBe(false);
    expect(signIn.isAnswer({ ...answer, address: wrong })).toBe(false);
  }
});

test('what was found has an id, a name and a place', () => {
  expect(signIn.isFoundList([found, { ...found, id: 'h2', address: null }])).toBe(true);
  expect(signIn.isFoundList([{ ...found, id: 'a/b' }])).toBe(false);
  expect(signIn.isFoundList([{ ...found, name: '' }])).toBe(false);
  expect(signIn.isFoundList([{ ...found, place: null }])).toBe(false);
});

test('it says where it was found, also in a way that only a later 3.x knows', () => {
  for (const from of ['environment', 'person', 'repo', 'managed', 'a_later_one', 'x'.repeat(64)]) {
    expect(signIn.isFoundList([{ ...found, from }])).toBe(true);
    expect(signIn.isAnswer({ ...answer, from })).toBe(true);
  }
  for (const from of ['', 'x'.repeat(65), null]) {
    expect(signIn.isFoundList([{ ...found, from }])).toBe(false);
    expect(signIn.isAnswer({ ...answer, from })).toBe(false);
  }
});

test('headers say whether they carry a sign-in', () => {
  const headers = { ...found, name: 'ANTHROPIC_CUSTOM_HEADERS' };
  for (const carriesSignIn of [true, false, null]) {
    expect(signIn.isFoundList([{ ...headers, carriesSignIn }])).toBe(true);
  }
  expect(signIn.isFoundList([{ ...headers, carriesSignIn: 'yes' }])).toBe(false);
});

test('at most 20 are asked about at once', () => {
  expect(signIn.isFoundList(Array.from({ length: 20 }, () => found))).toBe(true);
  expect(signIn.isFoundList(Array.from({ length: 21 }, () => found))).toBe(false);
});

// No real host is this long, but `URL` takes one.
const origin = (length: number): string => `https://${'a.'.repeat(200)}`.slice(0, length - 1) + 'a';

test('an origin has at most 300 characters', () => {
  for (const [length, good] of [
    [300, true],
    [301, false],
  ] as const) {
    const long = { ...address, origin: origin(length) };
    expect(long.origin).toHaveLength(length);
    expect(new URL(long.origin).origin).toBe(long.origin);
    expect(signIn.isFoundList([{ ...found, address: long }])).toBe(good);
    expect(signIn.isAnswer({ ...answer, address: long })).toBe(good);
  }
});
