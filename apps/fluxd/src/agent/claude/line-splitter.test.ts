import { expect, test } from 'vitest';

import { lineSplitter } from './line-splitter.ts';

const split = (limit: number, chunks: readonly string[]): string[] => {
  const got: string[] = [];
  const { push } = lineSplitter(
    limit,
    (line) => {
      got.push(line);
    },
    () => {
      got.push('TOO LONG');
    },
  );
  for (const chunk of chunks) push(chunk);
  return got;
};

test('lines come out whole, however the stream was cut', () => {
  expect(split(10, ['a', 'b\nc', 'd\n\n', '  \ne\n', 'f'])).toEqual(['ab', 'cd', 'e']);
});

test('a line over the limit is dropped once, and the next one is fine', () => {
  expect(split(4, ['1234\n', '12', '345', '678', '9\nok\n'])).toEqual(['1234', 'TOO LONG', 'ok']);
  expect(split(4, ['12345\nok\n'])).toEqual(['TOO LONG', 'ok']);
});
