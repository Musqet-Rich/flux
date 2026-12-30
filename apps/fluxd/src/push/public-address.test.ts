import { expect, test } from 'vitest';

import { publicAddress } from './public-address.ts';

test.each([
  '0.0.0.0',
  '10.1.2.3',
  '100.64.0.1',
  '127.0.0.1',
  '127.255.0.9',
  '169.254.169.254',
  '172.31.255.255',
  '192.168.1.1',
  '198.18.0.1',
  '224.0.0.1',
  '255.255.255.255',
  '::',
  '::1',
  '::ffff:127.0.0.1',
  '::ffff:8.8.8.8',
  '64:ff9b::7f00:1',
  'fc00::1',
  'fd12::1',
  'fe80::1',
  'ff02::1',
  '2001:db8::1',
  '2002:7f00:1::',
  'push.example.net',
  '',
])('%s is not on the open internet', (address) => {
  expect(publicAddress.isPublic(address)).toBe(false);
});

test.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2a00:1450:4001:81b::200a', '2606:4700::1'])(
  '%s is',
  (address) => {
    expect(publicAddress.isPublic(address)).toBe(true);
  },
);

test.each([
  'https://push.example.net/some',
  'https://push.example.net:443/some',
  'https://8.8.8.8/some',
  'https://[2606:4700::1]/some',
])('a push service can be at %s', (endpoint) => {
  expect(publicAddress.isPossible(endpoint)).toBe(true);
});

test.each([
  'http://push.example.net/some',
  'https://push.example.net:8443/some',
  'https://user@push.example.net/some',
  'https://:pass@push.example.net/some',
  'https://localhost/some',
  'https://127.0.0.1/some',
  // The same address, written in other ways.
  'https://2130706433/some',
  'https://0x7f.1/some',
  'https://[::1]/some',
  'https://[::ffff:127.0.0.1]/some',
  'https://192.168.1.1/some',
  'file:///some',
  'https://',
  'nothing',
])('none can be at %s', (endpoint) => {
  expect(publicAddress.isPossible(endpoint)).toBe(false);
});

test('of what a name leads to, it takes only what is public', () => {
  const [good, bad] = [
    { address: '8.8.8.8', family: 4 },
    { address: '10.0.0.1', family: 4 },
  ];
  expect(publicAddress.among([bad, good])).toEqual([good]);
});
