import { expect, test } from 'vitest';

import { shownName } from './shown-name.ts';

test.each([
  ['Phone', 'Phone'],
  ['  A\r\n\tphone\u2028here ', 'A phone here'],
  ['\u202Eenohp\u2069', 'enohp'],
  ['half \uD83D', 'half'],
  ['Zo\u00EB \u{1F600}', 'Zo\u00EB \u{1F600}'],
  [`a${'\u0301'.repeat(50)}`, `a${'\u0301'.repeat(4)}`],
])('%j is shown as %j', (name, shown) => {
  expect(shownName(name)).toBe(shown);
});

test.each([undefined, '', ' \n ', '\u200B\u2800'])('%j is nothing to show', (name) => {
  expect(shownName(name)).toBeUndefined();
});
