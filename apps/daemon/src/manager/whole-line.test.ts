import { expect, test } from 'vitest';

import { wholeLine } from './whole-line.ts';

// A report kept whole on one line (whole-line.ts): line breaks flatten to a space, and a cut past
// 4,000 graphemes never splits an emoji or a surrogate pair.

const family = '👨‍👩‍👧';

test('line breaks and the space round them flatten to one space', () => {
  expect(wholeLine('  done\n\n  PR #9 merged \n')).toBe('done PR #9 merged');
});

test('a text of exactly 4,000 graphemes is kept whole, however many units they take', () => {
  const text = '😀'.repeat(4_000);
  expect(wholeLine(text)).toBe(text);
});

test('the cut counts graphemes, so an emoji astride it is kept whole', () => {
  const text = `${'x'.repeat(3_999)}😀😀y`;
  expect(wholeLine(text)).toBe(`${'x'.repeat(3_999)}😀… (2 more characters)`);
});

test('a joined emoji astride the cut is kept whole', () => {
  const text = `${'x'.repeat(3_999)}${family}${family}`;
  expect(wholeLine(text)).toBe(`${'x'.repeat(3_999)}${family}… (1 more character)`);
});

test('every line break a reader may honour flattens, not just a newline', () => {
  expect(wholeLine('a\r\nb\rc\u2028d\u2029e\u0085f')).toBe('a b c d e f');
});
