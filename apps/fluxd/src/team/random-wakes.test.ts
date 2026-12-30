import { expect, test } from 'vitest';

import { randomWakes } from '../../test/random-wakes.ts';

// Any team at any time, held against a slow and plain second version of the rules (6-director, 3.3).

const minute = 60_000;
const seeds = [1, 2, 3];

test.each(seeds)('seed %i', { timeout: 60_000 }, async (seed) => {
  const { step, end, written, given, apart } = await randomWakes(seed);
  for (let at = 0; at < 120; at += 1) {
    for (const { real, plain } of step()) expect(real).toEqual(plain);
  }
  end();
  // Each once, and none is lost: what is no cause came along or told of itself at rest.
  expect(given().toSorted()).toEqual(written().toSorted());
  expect(Math.min(...apart())).toBeGreaterThanOrEqual(2 * minute);
});
