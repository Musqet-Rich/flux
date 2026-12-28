import { expect, test } from 'vitest';

import { describeAddress } from './describe-address.ts';

const boxKey = Buffer.from('a made-up key');

test('an address is told as its origin, and whether it has a path', () => {
  expect(describeAddress('https://gateway.example:8443', boxKey)).toMatchObject({
    origin: 'https://gateway.example:8443',
    hasPath: false,
    hash: expect.any(String) as string,
  });
  expect(describeAddress('https://gateway.example/team/secret', boxKey)).toMatchObject({
    origin: 'https://gateway.example',
    hasPath: true,
    hash: expect.any(String) as string,
  });
});

test.each([
  'https://user:hidden@gateway.example',
  'https://user@gateway.example',
  'https://:hidden@gateway.example',
  'https://gateway.example?key=hidden',
  'https://gateway.example/#hidden',
  'hidden',
  'mailto:hidden',
])('%s cannot be agreed to, and nothing hidden is told', (address) => {
  const told = describeAddress(address, boxKey);
  expect(told).not.toHaveProperty('hash');
  expect(JSON.stringify(told)).not.toContain('hidden');
});

test('any change to the whole is another hash', () => {
  // The last three are the same place in other words.
  const all = [
    'https://a.example/x',
    'https://a.example',
    'https://a.example/',
    'HTTPS://a.example',
  ];
  const hashes = all.map((address) => describeAddress(address, boxKey).hash);
  expect(new Set(hashes).size).toBe(4);
});

test('another box gives another hash, so none can be tested against this one', () => {
  const [mine, theirs] = [boxKey, Buffer.from('another key')].map(
    (key) => describeAddress('https://a.example', key).hash,
  );
  expect(mine).not.toBe(theirs);
});
