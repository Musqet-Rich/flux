import { expect, test } from 'vitest';

import { isBlank } from './is-blank.ts';

test.each([
  '',
  ' \n\t ',
  '\u0007',
  '\u200B',
  '\u202E',
  '\u2060',
  '\u3164',
  '\u2800',
  ' \u200B\u202E ',
])('nothing can be seen of %j', (text) => {
  expect(isBlank(text)).toBe(true);
});

test.each(['a', '.', '\u200Ba', '👩\u200D👧', 'שלום', '\u0301'])(
  'something can be seen of %j',
  (text) => {
    expect(isBlank(text)).toBe(false);
  },
);
