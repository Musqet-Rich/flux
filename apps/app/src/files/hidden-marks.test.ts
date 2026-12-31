import { expect, test } from 'vitest';

import { hiddenMarks } from './hidden-marks.ts';

const read = (text: string): string =>
  hiddenMarks(text)
    .map(({ text: part }) => part)
    .join('');

test('characters that cannot be seen or turn the writing round have a mark', () => {
  expect(hiddenMarks("'user\u202E \u2066// only")).toEqual([
    { text: "'user", isMark: false },
    { text: '[U+202E]', isMark: true },
    { text: ' ', isMark: false },
    { text: '[U+2066]', isMark: true },
    { text: '// only', isMark: false },
  ]);
  expect(hiddenMarks('')).toEqual([]);
});

test.each([
  ['a zero-width blank', 'a\u200Bb', 'a[U+200B]b'],
  ['a soft hyphen', 'a\u00ADb', 'a[U+00AD]b'],
  ['a mark of the byte order', '\uFEFFa', '[U+FEFF]a'],
  ['a letter without a shape', 'a\u3164 = 1', 'a[U+3164] = 1'],
  ['control characters', 'a\u001B[1m\u0000', 'a[U+001B][1m[U+0000]'],
  ['the end of a line for some programs', '// a\u2028b()', '// a[U+2028]b()'],
  ['a return inside a line', 'a\rb', 'a[U+000D]b'],
  ['letters hidden after an emoji', '😀\u{E0061}\u{E0062}', '😀[U+E0061 U+E0062]'],
  ['many of one', `a${'\u200B'.repeat(500)}\u200C`, 'a[U+200B ×500 U+200C]'],
  ['a joiner between Latin letters', 'a\u200Db\u200Cc', 'a[U+200D]b[U+200C]c'],
  ['a sign for emoji after a digit or a letter', 'a1\uFE0F b\uFE0F', 'a1[U+FE0F] b[U+FE0F]'],
  ['a joiner after an emoji alone', '😀\u200D a', '😀[U+200D] a'],
])('%s', (_name, text, drawn) => {
  expect(read(text)).toBe(drawn);
});

test.each([
  ['tabs and the ends of lines', '\ta\r\n\tb\n\r\nc\r'],
  ['emoji that are joined or have a colour', '👩🏽‍💻 👨‍👩‍👧‍👦 🏳️‍🌈 🏴‍☠️ ❤️‍🔥 ❤️ ☑︎ ✌🏿'],
  ['flags and keys', '🇨🇭 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿 1️⃣ #️⃣'],
  ['Hebrew and Arabic', 'const a = "שלום עולם"; // مرحبا بالعالم'],
  ['Persian with its joiner', 'می\u200Cخواهم'],
  ['Hindi and Sinhala with theirs', 'क्\u200Dष क्\u200Cष ශ්\u200Dරී'],
  ['accents', 'cafe\u0301 Zürich'],
])('stays as it is: %s', (_name, text) => {
  expect(hiddenMarks(text)).toEqual([{ text, isMark: false }]);
});

test('very many of them do not make very many parts, and none is left out', () => {
  const parts = hiddenMarks('a\u200B'.repeat(100_000));
  expect(parts).toHaveLength(2001);
  expect(parts.map(({ text }) => text).join('')).toBe('a[U+200B]'.repeat(100_000));
  expect(hiddenMarks('\u200B\u200C'.repeat(100_000))).toHaveLength(1);
  expect(hiddenMarks(`😀${'\u200D😀'.repeat(100_000)}`)).toHaveLength(1);
});
