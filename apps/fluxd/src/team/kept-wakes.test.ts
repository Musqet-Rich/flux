import { expect, test } from 'vitest';

import { keptWakes } from '../../test/kept-wakes.ts';

// The answer that is kept of each manager is what it would be if it were asked anew, whatever was written
// since. Also when a wake comes back unread to one that is Director no more, with nothing after it.

test.each([1, 2, 3])('seed %i', async (seed) => {
  const { step, did } = await keptWakes(seed);
  for (let at = 0; at < 100; at += 1) {
    const { kept, anew } = step();
    // With what was done, so that a failure says it.
    expect({ did, says: kept }).toEqual({ did, says: anew });
  }
});
