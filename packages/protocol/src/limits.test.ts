import { expect, test } from 'vitest';

import { limits } from './limits.ts';

test('are the numbers 3.0 is frozen with', () => {
  expect(limits).toEqual({
    frame: 1_048_576,
    message: 1_048_576,
    control: 4096,
    hello: 65_536,
    entry: 262_144,
    memberRecord: 16_384,
    depth: 64,
  });
});
