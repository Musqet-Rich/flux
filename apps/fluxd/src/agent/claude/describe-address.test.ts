import { expect, test } from 'vitest';

import { describeAddress } from './describe-address.ts';

test('an address is told as its origin, and whether it has a path', () => {
  expect(describeAddress('https://gateway.example:8443')).toMatchObject({
    origin: 'https://gateway.example:8443',
    hasPath: false,
    canBeAgreed: true,
  });
  expect(describeAddress('https://gateway.example/team/secret')).toMatchObject({
    origin: 'https://gateway.example',
    hasPath: true,
    canBeAgreed: true,
  });
});

test.each([
  'https://user:hidden@gateway.example',
  'https://user@gateway.example',
  'https://gateway.example?key=hidden',
  'https://gateway.example/#hidden',
  'hidden',
  'mailto:hidden',
])('%s cannot be agreed to, and nothing hidden is told', (address) => {
  const told = describeAddress(address);
  expect(told.canBeAgreed).toBe(false);
  expect(JSON.stringify(told)).not.toContain('hidden');
});

test('any change to the whole is another hash', () => {
  const hashes = ['https://a.example/x', 'https://a.example/y'].map((a) => describeAddress(a).hash);
  expect(new Set(hashes).size).toBe(2);
});
