import { expect, test } from 'vitest';

import { firstLine } from './first-line.ts';

test.each(['\n', '\r\n', '\r', '\v', '\f', '\u0085', '\u2028', '\u2029'])(
  'the first line ends at %j, as in fluxd',
  (end) => {
    expect(firstLine(`\n First${end}Second`)).toBe('First');
  },
);

test('of nothing it is nothing', () => {
  expect(firstLine('')).toBe('');
});
