import { expect, test } from 'vitest';

import { lineRuns } from './line-runs.ts';

test('lines of one kind that follow each other are one, each with its sign', () => {
  const lines = [' a', '-b', '-c', '+d', '\\ No newline at end of file', ' e'];
  expect(lineRuns({ before: 1, after: 1, lines })).toEqual([
    { at: 0, is: 'same', text: ' a' },
    { at: 1, is: 'gone', text: '-b\n-c' },
    { at: 3, is: 'new', text: '+d' },
    { at: 4, is: 'same', text: '\\ No newline at end of file\n e' },
  ]);
});

test('a line of which only the start is there says so', () => {
  const [run] = lineRuns({ before: 1, after: 1, lines: ['+a', '+b'], long: [0] });
  expect(run?.text).toBe('+a … (there is more of this line)\n+b');
});

test('a piece without lines has none', () => {
  expect(lineRuns({ before: 0, after: 0, lines: [] })).toEqual([]);
});
