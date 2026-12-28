import { expect, test } from 'vitest';

import { splitText } from './split-text.ts';

test('a text that fits stays one piece', () => {
  expect(splitText('hello', 7)).toEqual(['hello']);
});

test('one that does not is cut into pieces that all fit', () => {
  const pieces = splitText('a"b\n'.repeat(50), 20);
  expect(pieces.join('')).toBe('a"b\n'.repeat(50));
  expect(pieces.every((one) => Buffer.byteLength(JSON.stringify(one)) <= 20)).toBe(true);
});

test('no character is cut in two', () => {
  for (const text of ['😀'.repeat(33), `a${'😀'.repeat(33)}`]) {
    const pieces = splitText(text, 16);
    expect(pieces.join('')).toBe(text);
    expect(pieces.every((one) => one.isWellFormed())).toBe(true);
  }
});
