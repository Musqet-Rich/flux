import { toolDetails } from '@flux/protocol';
import { expect, test } from 'vitest';

import { toolsText } from './tools-text.ts';

test.each([
  ['all of them', 24, 24, undefined],
  ['more than the end of the turn counted', 25, 24, undefined],
  [
    'some that the box has not kept',
    22,
    24,
    '22 of 24 tools are listed. Its box has nothing of the others.',
  ],
  ['only one', 1, 3, '1 of 3 tools is listed. Its box has nothing of the others.'],
  [
    'more than a box keeps',
    toolDetails.most,
    6210,
    'The first 5,000 of 6,210 tools are listed. A box keeps no more of one turn.',
  ],
  ['just as many as a box keeps', toolDetails.most, toolDetails.most, undefined],
])('a list with %s', (_, listed, count, said) => {
  expect(toolsText.lacking(listed, count)).toBe(said);
});
