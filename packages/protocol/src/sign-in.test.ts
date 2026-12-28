import { expect, test } from 'vitest';

import { signIn } from './sign-in.ts';

const found = {
  id: 'h1',
  name: 'ANTHROPIC_BASE_URL',
  place: 'example.com/team/web .claude/settings.json',
};

test.each([
  'https://gateway.example.com',
  'https://gateway.example.com/',
  'https://gateway.example.com:8443/team/@web/v1',
  'http://127.0.0.1:4000',
  'http://[2001:db8::1]:4000/v1',
])('an address: %s', (address) => {
  expect(signIn.isAddress(address)).toBe(true);
});

test.each([
  'https://user@example.com',
  'https://user:word@example.com/v1',
  'https://:word@example.com',
  'https:///user:word@example.com',
  'https://example.com\\@other.example.com',
  'https://example.com?token=1',
  'https://example.com/v1?token=1',
  'https://example.com/v1?',
  'https://example.com/v1#token',
  'https://example.com/v 1',
  'https://example.com/v1\n',
  'https://ex\u0430mple.com',
  'https://example.com:99999',
  'https://',
  'example.com',
  'file:///etc/hosts',
  'https://example.com/'.padEnd(2049, 'x'),
  '',
  5,
])('no address: %j', (address) => {
  expect(signIn.isAddress(address)).toBe(false);
  expect(signIn.isFound({ ...found, address })).toBe(false);
  expect(signIn.isAnswer({ ...found, answer: 'use', address })).toBe(false);
});

test('what was found has an id, a name and a place', () => {
  expect(signIn.isFound(found)).toBe(true);
  expect(signIn.isFound({ ...found, address: null })).toBe(true);
  expect(signIn.isFound({ ...found, id: 'a/b' })).toBe(false);
  expect(signIn.isFound({ ...found, name: '' })).toBe(false);
  expect(signIn.isFound({ ...found, place: null })).toBe(false);
});
