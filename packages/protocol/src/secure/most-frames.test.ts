import { expect, test } from 'vitest';

import { mostFrames } from './most-frames.ts';

test('is the number 3.0 is frozen with', () => {
  expect(mostFrames).toBe(4_294_967_296n);
});
