import { expect, test } from 'vitest';

import { titleOf } from './title-of.ts';

test('the title is the first six words, on one line', () => {
  expect(titleOf(' Mend\nthe  login page and then the rest')).toBe('Mend the login page and then');
});

test('it is never too long, and ends with a whole letter', () => {
  expect(titleOf('x'.repeat(200))).toHaveLength(80);
  const face = '\u{1F600}';
  expect(titleOf(`x${face.repeat(60)}`)).toBe(`x${face.repeat(39)}`);
});
