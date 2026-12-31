import type { IncomingMessage } from 'node:http';
import { expect, test } from 'vitest';

import { addressKey } from './address-key.ts';

const from = (remoteAddress?: string, forwarded?: string): IncomingMessage =>
  ({
    socket: { remoteAddress },
    headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
  }) as unknown as IncomingMessage;

const keyOf = (address: string): string => addressKey(from(address), false);

const behindProxy = (forwarded?: string): string => addressKey(from('127.0.0.1', forwarded), true);

test('an IPv4 address counts by itself, also when written as IPv6', () => {
  expect(keyOf('192.0.2.1')).toBe('192.0.2.1');
  expect(keyOf('::ffff:192.0.2.1')).toBe('192.0.2.1');
  expect(keyOf('::ffff:c000:201')).toBe('192.0.2.1');
});

test.each([
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
  ['2001:DB8:1:2::9', '2001:db8:1:2::/64'],
  ['2001:0db8:0001:0002:ffff::', '2001:db8:1:2::/64'],
  ['2001:db8:1:3::9', '2001:db8:1:3::/64'],
  ['2001:db8::1:2:3:4:5', '2001:db8:0:1::/64'],
  ['fe80::1%en0', 'fe80:0:0:0::/64'],
  ['::1', '0:0:0:0::/64'],
])('%s counts as %s', (address, block) => {
  expect(keyOf(address)).toBe(block);
});

test('without the setting the header is not believed', () => {
  expect(addressKey(from('192.0.2.1', '198.51.100.7'), false)).toBe('192.0.2.1');
});

test('with it, only the address that the proxy added counts', () => {
  expect(behindProxy('198.51.100.7')).toBe('198.51.100.7');
  expect(behindProxy('10.0.0.1, 198.51.100.7')).toBe('198.51.100.7');
  expect(behindProxy('2001:db8:1:2::9')).toBe('2001:db8:1:2::/64');
  expect(behindProxy()).toBe('127.0.0.1');
});

test.each(['10.0.0.2', '::ffff:172.18.0.2', '100.64.0.2', 'fd00::2', 'fe80::2%eth0', '::1'])(
  'a proxy at %s is believed',
  (proxy) => {
    expect(addressKey(from(proxy, '198.51.100.7'), true)).toBe('198.51.100.7');
  },
);

test.each([
  ['192.0.2.1', '192.0.2.1'],
  ['::ffff:192.0.2.1', '192.0.2.1'],
  ['172.32.0.1', '172.32.0.1'],
  ['2001:db8:1:2::9', '2001:db8:1:2::/64'],
])('whoever comes from the internet, %s, counts as %s, whatever it says', (own, key) => {
  for (const made of ['198.51.100.7', '10.0.0.1', '2001:db8:9:9::1', undefined])
    expect(addressKey(from(own, made), true)).toBe(key);
});

test.each(['', 'unknown', '198.51.100.7:4711', '198.51.100.7,'])(
  'an entry that is no address, %j, counts as the proxy',
  (forwarded) => {
    expect(behindProxy(forwarded)).toBe('127.0.0.1');
  },
);

test('a connection that is already gone has no address', () => {
  expect(addressKey(from(), false)).toBe('');
});
