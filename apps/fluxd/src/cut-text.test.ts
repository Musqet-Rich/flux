import { expect, test } from 'vitest';

import { cutText } from './cut-text.ts';

test.each([
  ['ab', 2, 'ab'],
  ['abc', 2, 'ab'],
  // Two units for one character: it is there or it is not.
  ['a🙂', 2, 'a'],
  ['a🙂', 3, 'a🙂'],
])('%s cut at %i', (text, most, cut) => {
  expect(cutText(text, most)).toBe(cut);
});
