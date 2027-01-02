import { expect, test } from 'vitest';

import { splitToolText } from './split-tool-text.ts';

const split = (text: string, given?: number, has?: number): [string, string][] => {
  const bytes = new TextEncoder().encode(text);
  const here = bytes.slice(0, has);
  const half = Math.floor(here.length / 2);
  const parts = [here.slice(0, half), here.slice(half)];
  const file = { parts, has: here.length, size: bytes.length, version: '1', given };
  return splitToolText(file).map(({ of, text: shown }) => [of, shown]);
};

test.each<[string, string, number | undefined, number | undefined, [string, string][]]>([
  [
    'both, also if each has an empty line',
    'a\n\nb\n\nc\n\nd',
    4,
    undefined,
    [
      ['given', 'a\n\nb'],
      ['gave', 'c\n\nd'],
    ],
  ],
  [
    'nothing that came out',
    'a: 1',
    4,
    undefined,
    [
      ['given', 'a: 1'],
      ['gave', ''],
    ],
  ],
  ['nothing that went in', 'out', 0, undefined, [['gave', 'out']]],
  ['nothing at all', '', 0, undefined, [['gave', '']]],
  ['a box that does not say where it ends', 'a\n\nb', undefined, undefined, [['both', 'a\n\nb']]],
  ['a box that says what cannot be', 'a\n\nb', 9, undefined, [['both', 'a\n\nb']]],
  ['a box that leaves no room for the empty line', 'abcX', 3, undefined, [['both', 'abcX']]],
  ['or for what comes behind it', 'abc\nX', 3, undefined, [['both', 'abc\nX']]],
  ['a short one that nothing went into', 'ok', 0, undefined, [['gave', 'ok']]],
  ['the first half of what went in', 'abcdef\n\nout', 6, 3, [['given', 'abc']]],
  ['all that went in and nothing of the rest', 'abcdef\n\nout', 6, 8, [['given', 'abcdef']]],
  [
    'a letter of which only the beginning is here',
    'a\n\n€€',
    1,
    7,
    [
      ['given', 'a'],
      ['gave', '€'],
    ],
  ],
])('%s', (_, text, given, has, expected) => {
  expect(split(text, given, has)).toEqual(expected);
});

test('a letter that is cut between two parts is whole, and a mark at the start stays', () => {
  expect(split('\uFEFF€')).toEqual([['both', '\uFEFF€']]);
});
