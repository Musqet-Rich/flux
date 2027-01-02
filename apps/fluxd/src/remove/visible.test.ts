import { expect, test } from 'vitest';

import { typedPath } from './typed-path.ts';
import { visible } from './visible.ts';

test.each([
  ['two\nlines\r', String.raw`two\u{a}lines\u{d}`],
  ['\u001B[2K\u009B8m', String.raw`\u{1b}[2K\u{9b}8m`],
  ['a\u2028b\u2029c\u0085', String.raw`a\u{2028}b\u{2029}c\u{85}`],
  ['\u202Etxt.exe\u2066', String.raw`\u{202e}txt.exe\u{2066}`],
  ['a\u200Bb\uFEFF\u2800', String.raw`a\u{200b}b\u{feff}\u{2800}`],
  ['\u{E0041}\uE000', String.raw`\u{e0041}\u{e000}`],
])('%j is shown by the numbers of its signs, and no line is given to type', (name, shown) => {
  expect(visible(name)).toBe(shown);
  expect(typedPath(name)).toBeUndefined();
});

test('spaces in a row are shown by their numbers, so nothing after them looks like a line of ours', () => {
  const gap = ' '.repeat(3);
  expect(visible(`a${gap}These stay: b c`)).toBe(String.raw`a\u{20}\u{20}\u{20}These stay: b c`);
  expect(visible('a\u00A0\u3000b\u2003c')).toBe('a\\u{a0}\\u{3000}b\u2003c');
  // In quotes they can be typed.
  expect(typedPath(`/a${gap}b`)).toBe(`'/a${gap}b'`);
});

test('any other name stays as it is', () => {
  const name = "Ünser 'Häuschen' 文書 😀";
  expect(visible(name)).toBe(name);
  expect(typedPath(name)).toBe(String.raw`'Ünser '\''Häuschen'\'' 文書 😀'`);
});
