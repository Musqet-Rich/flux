import { expect, test, vi } from 'vitest';

import { mathsInText } from './maths-in-text.ts';
import { readLimits } from './read-limits.ts';

test.each([
  ['to its end', `$$${'x'.repeat(100)}$$\nand more`, 104],
  ['to an empty line', `$$${'x'.repeat(100)}\n\n${'y'.repeat(100)}`, 104],
  ['as far as one can go', `$$${'x'.repeat(5000)}`, 2010],
])('a formula in lines of its own is counted %s', (_, text, letters) => {
  const limits = readLimits('whole');
  const look = vi.spyOn(limits, 'look');
  mathsInText(limits).nextBlock(text);
  expect(look.mock.calls.at(-1)).toEqual([letters]);
  // Before that, what one was looked for in.
  expect(look).toHaveBeenCalledTimes(2);
});
