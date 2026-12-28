import { expect, test } from 'vitest';

import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';

const ascii = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

// RFC 4648, section 10, without the padding.
test.each([
  ['', ''],
  ['f', 'Zg'],
  ['fo', 'Zm8'],
  ['foo', 'Zm9v'],
  ['foob', 'Zm9vYg'],
  ['fooba', 'Zm9vYmE'],
  ['foobar', 'Zm9vYmFy'],
])('%o is %o', (text, encoded) => {
  expect(base64url.encode(ascii(text))).toBe(encoded);
  expect(base64url.decode(encoded)).toEqual(ascii(text));
});

test('uses the two signs that are safe in a URL', () => {
  const data = new Uint8Array([0xfb, 0xff, 0xfe, 0xfb, 0xff, 0xfe]);
  expect(base64url.encode(data)).toBe('-__--__-');
  expect(base64url.decode('-__--__-')).toEqual(data);
});

test('a key or secret comes out as its guard wants it', () => {
  for (let byte = 0; byte < 256; byte += 1) {
    expect(ids.isKey(base64url.encode(new Uint8Array(32).fill(byte)))).toBe(true);
    expect(ids.isSecret(base64url.encode(new Uint8Array(16).fill(byte)))).toBe(true);
  }
});
