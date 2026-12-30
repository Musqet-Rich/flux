import { expect, test } from 'vitest';

import { isAnimated } from './is-animated.ts';

const bytes = (text: string): Uint8Array =>
  Uint8Array.from(text, (letter) => Number(letter.codePointAt(0)));
// A chunk of a PNG: its length, its name, what is in it and its sum.
const chunk = (name: string, content = ''): string =>
  `\0\0\0${String.fromCodePoint(content.length)}${name}${content}1234`;
const png = (...chunks: string[]): Uint8Array =>
  bytes(['\u0089PNG\r\n\u001A\n', chunk('IHDR', 'x'.repeat(13)), ...chunks].join(''));
const webp = (format: string, flags = ''): Uint8Array =>
  bytes(`RIFF1234WEBP${format}\u000A\0\0\0${flags}`);

test('a PNG moves if it says so before its first picture', () => {
  expect(isAnimated(png(chunk('gAMA', 'acTL'), chunk('acTL', '12345678')))).toBe(true);
  expect(isAnimated(png(chunk('IDAT', 'x'), chunk('acTL', '12345678')))).toBe(false);
  expect(isAnimated(png(chunk('tEXt', 'xxxxacTLxxxx')))).toBe(false);
  // Cut off in the middle of a chunk.
  expect(isAnimated(png().subarray(0, 20))).toBe(false);
  // Part of something larger, as a view of it.
  const all = new Uint8Array([...bytes('before'), ...png(chunk('acTL'))]);
  expect(isAnimated(all.subarray(6))).toBe(true);
});

test('a WebP moves if its header has the flag for that', () => {
  expect(isAnimated(webp('VP8X', '\u0012'))).toBe(true);
  expect(isAnimated(webp('VP8X', '\u0010'))).toBe(false);
  expect(isAnimated(webp('VP8 ', '\u0002'))).toBe(false);
  expect(isAnimated(webp('VP8X'))).toBe(false);
});

test('a GIF counts as one, and nothing else does', () => {
  expect(isAnimated(bytes('GIF89a'))).toBe(true);
  expect(isAnimated(bytes('\u00FF\u00D8\u00FF\u00E0'))).toBe(false);
  expect(isAnimated(bytes(''))).toBe(false);
});
