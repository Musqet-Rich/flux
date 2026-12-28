import { expect, test } from 'vitest';

import { utf8 } from './utf8.ts';

test('text comes back as it was, with a leading mark too', () => {
  for (const text of ['', 'Größe 🙂', '\u{FEFF}marked']) {
    expect(utf8.decode(utf8.encode(text))).toBe(text);
  }
});

test.each([[[0xff]], [[0xc3]], [[0xc0, 0x80]], [[0xed, 0xa0, 0x80]]])('%o is no text', (bytes) => {
  expect(utf8.decode(new Uint8Array(bytes))).toBeUndefined();
});
