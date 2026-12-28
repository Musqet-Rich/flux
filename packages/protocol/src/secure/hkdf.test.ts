import { expect, test } from 'vitest';

import { hkdf } from './hkdf.ts';

const hex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text.match(/../gu) ?? [], (byte) => Number.parseInt(byte, 16));

test.each([
  {
    name: 'A.1',
    secret: '0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b', // secrets-allow
    salt: '000102030405060708090a0b0c',
    info: 'f0f1f2f3f4f5f6f7f8f9',
    output: '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865', // secrets-allow
  },
  {
    name: 'A.3',
    secret: '0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b', // secrets-allow
    salt: '',
    info: '',
    output: '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8', // secrets-allow
  },
])('the example of RFC 5869, $name', async ({ secret, salt, info, output }) => {
  const length = output.length / 2;
  const input = { secret: hex(secret), salt: hex(salt), info: hex(info), length };
  expect(await hkdf(input)).toEqual(hex(output));
});
