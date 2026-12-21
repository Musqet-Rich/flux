import { expect, test } from 'vitest';

import { wholeLine } from './whole-line.ts';

// A report kept whole on one line (whole-line.ts): every line break flattens to a space, and a
// cut past 4,000 characters falls on a grapheme boundary, so it never splits an emoji.

const family = '👨‍👩‍👧';

test('line breaks and the space round them flatten to one space', () => {
  expect(wholeLine('  done\n\n  PR #9 merged \n')).toBe('done PR #9 merged');
});

test('every line break a reader may honour flattens, not just a newline', () => {
  expect(wholeLine('a\r\nb\rc\u2028d\u2029e\u0085f\vg\fh\u001Ci')).toBe('a b c d e f g h i');
});

test('exactly 4,000 characters are kept whole; one more is cut and counted', () => {
  expect(wholeLine('x'.repeat(4_000))).toBe('x'.repeat(4_000));
  expect(wholeLine('x'.repeat(4_001))).toBe(`${'x'.repeat(4_000)}… (1 more character)`);
});

test('a surrogate pair astride the cut is left out whole', () => {
  expect(wholeLine(`${'x'.repeat(3_999)}😀y`)).toBe(`${'x'.repeat(3_999)}… (3 more characters)`);
});

test('a joined emoji astride the cut is left out whole', () => {
  const text = `${'x'.repeat(3_995)}${family}`;
  expect(wholeLine(text)).toBe(`${'x'.repeat(3_995)}… (8 more characters)`);
});

test('one grapheme of any length still stops at the cap', () => {
  const text = `ok a${'\u0301'.repeat(10_000)}`;
  expect(wholeLine(text)).toBe('ok… (10002 more characters)');
});

test('long runs of breaks and spaces flatten in linear time', () => {
  expect(wholeLine(`a${'\r\n \n'.repeat(20_000)}b`)).toBe('a b');
  expect(wholeLine(`a${' '.repeat(40_000)}b`)).toBe('a… (40001 more characters)');
});
