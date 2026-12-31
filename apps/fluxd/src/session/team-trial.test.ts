// @full-writes
import { expect, test } from 'vitest';

import { teamTrial } from '../../test/team-trial.ts';
import { tempFolder } from '../../test/temp-folder.ts';

// A Director, two Leads and four Builders, and anything may happen to them: every kind of end, Stops, limits,
// clearing, another Director or none, and a fluxd that is killed at any write. Afterwards all rules of 6-director 3.3 held.

// Each of these goes through what is named here. If something changed and it does not any more, take a seed
// that does: a seed that passes by chance says nothing of what it did not try.
test.each([
  [
    23,
    [
      'dies at rest',
      'takes a turn of its own',
      'right after the account is back',
      'by the operator',
    ],
  ],
  [26, ['takes a turn of its own', 'by the operator']],
  [47, ['dies at rest', 'and fluxd starts again']],
])('seed %i', { timeout: 60_000 }, async (seed, through) => {
  const { wrong, steps, kills, work } = await teamTrial(await tempFolder(), seed, 15, {
    leads: 2,
    each: 2,
  });
  const missing = through.filter((end) => !steps.some((step) => step.endsWith(end)));
  expect({ wrong, missing }, `seed ${String(seed)}\n${steps.join('\n')}`).toEqual({
    wrong: [],
    missing: [],
  });
  expect(kills).toBeGreaterThan(3);
  // Those of the ending are not in it: a team that stood still before proves nothing.
  expect(work.wakes).toBeGreaterThan(10);
});
