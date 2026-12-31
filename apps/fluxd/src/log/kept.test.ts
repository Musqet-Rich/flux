// @full-writes
import { expect, test } from 'vitest';

import { keptWorld } from './test/kept-world.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// What the store keeps in memory of every session is what its file says, whatever came and in whatever order.

test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('seed %i', (seed) => {
  const { act, differs } = keptWorld(seed);
  const did: string[] = [];
  for (let at = 0; at < 20; at += 1) {
    did.push(...act());
    // With what was done, so that a failure says it.
    expect({ did, differs: differs() }).toEqual({ did, differs: [] });
  }
});
