import { expect, test } from 'vitest';

import { isNearby } from './is-nearby.ts';

// The first and the last address of each network, and those just outside it.
test.each([
  ['126.255.255.255', '127.0.0.0', '127.255.255.255', '128.0.0.0'],
  ['9.255.255.255', '10.0.0.0', '10.255.255.255', '11.0.0.0'],
  ['172.15.255.255', '172.16.0.0', '172.31.255.255', '172.32.0.0'],
  ['192.167.255.255', '192.168.0.0', '192.168.255.255', '192.169.0.0'],
  ['100.63.255.255', '100.64.0.0', '100.127.255.255', '100.128.0.0'],
  ['169.253.255.255', '169.254.0.0', '169.254.255.255', '169.255.0.0'],
  ['::', '::1', '::1', '::2'],
  ['fbff:ffff::ffff', 'fc00::', 'fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fe00::'],
  ['fe7f:ffff::ffff', 'fe80::', 'febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fec0::'],
])('%s is outside, %s to %s are nearby, %s is outside', (before, first, last, after) => {
  expect([before, first, last, after].map((address) => isNearby(address))).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

test.each([
  ['::ffff:10.0.0.1', true],
  ['::ffff:a00:1', true],
  ['::FFFF:172.31.0.1', true],
  ['::ffff:127.0.0.1', true],
  ['::ffff:192.0.2.1', false],
  ['::ffff:c000:201', false],
  ['::ffff:172.32.0.1', false],
  // Another form, which is no IPv4 address any more.
  ['::10.0.0.1', false],
])('an IPv4 address written as IPv6, %s: %j', (address, is) => {
  expect(isNearby(address)).toBe(is);
});

test('a link-local address may name its interface', () => {
  expect(isNearby('fe80::1%eth0')).toBe(true);
  expect(isNearby('2001:db8::1%eth0')).toBe(false);
});

test.each(['', 'unknown', '10.0.0.1:80', '10.0.0'])('%j is no address', (text) => {
  expect(isNearby(text)).toBe(false);
});
