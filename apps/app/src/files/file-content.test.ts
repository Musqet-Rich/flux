import { expect, test } from 'vitest';

import { fileContent } from './file-content.ts';

const bytes = (...all: number[]): Uint8Array<ArrayBuffer> => Uint8Array.from(all);

test('a letter that begins in one part and ends in the next is one letter', () => {
  const content = fileContent([bytes(99, 0xc3), bytes(0xa9, 10)]);
  expect(content).toEqual({ is: 'text', texts: ['c', 'é\n'], isUtf8: true });
  expect(fileContent([bytes(99, 0xc3)])).toMatchObject({ texts: ['c'], isUtf8: true });
});

test('text that is not UTF-8 is shown, and says so', () => {
  expect(fileContent([bytes(99, 0xe9, 10)])).toEqual({
    is: 'text',
    texts: ['cé\n'],
    isUtf8: false,
  });
});

test('only what is in it says what it is', () => {
  const png = bytes(137, 80, 78, 71, 13, 10, 26, 10, 0);
  expect(fileContent([png])).toEqual({ is: 'picture' });
  expect(fileContent([bytes(127, 69, 0, 1)])).toEqual({ is: 'other' });
  const svg = new TextEncoder().encode('<svg onload="alert(1)"/>');
  expect(fileContent([svg])).toMatchObject({ is: 'text' });
});
