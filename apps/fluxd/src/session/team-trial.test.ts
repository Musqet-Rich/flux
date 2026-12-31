// @full-writes
import { expect, test } from 'vitest';

import { teamTrial } from '../../test/team-trial.ts';
import { tempFolder } from '../../test/temp-folder.ts';

// A Director, two Leads and four Builders, and anything may happen to them: every kind of end, Stops, limits,
// clearing, another Director or none, and a fluxd that is killed at any write. Afterwards all rules of 6-director 3.3 held.

test.each([1, 3])('seed %i', { timeout: 60_000 }, async (seed) => {
  const { wrong, steps, kills, wakes } = await teamTrial(await tempFolder(), seed, 60);
  expect(wrong, `seed ${String(seed)}\n${steps.join('\n')}`).toEqual([]);
  expect(Math.min(kills, wakes)).toBeGreaterThan(3);
});
