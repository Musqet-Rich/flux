// @full-writes
import { expect, test } from 'vitest';

import { teamTrial } from '../../test/team-trial.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { trialCount } from '../../test/trial-count.ts';

// A Director, two Leads and four Builders, and anything may happen to them: every kind of end, Stops, limits,
// clearing, another Director or none, and a fluxd that is killed at any write. Afterwards all rules of 6-director 3.3 held.

// Each of these goes through what is named here, and it did there what it is for. If something changed and it
// does not any more, take a seed that does: one that passes by chance says nothing of what it did not
// try. The long run by hand goes through the rest.
test.each([
  [
    407,
    9,
    [
      'a sleep',
      'compacting',
      'an order to several',
      'an order only to be known',
      'an order taken back',
      'an order that comes to nothing',
      'another Director',
      '"Go on" for the last of the row',
      'a turn that a kill cut',
      'a wait for a pull request',
    ],
  ],
  [
    177,
    12,
    [
      'a Stop by the operator',
      'a death at rest',
      'a restart within a limit',
      'a limit of one while others work on',
      'clearing',
      'an order that clears the context',
      'an order',
      'a word in the queue',
      'a word that steers',
      'a turn of its own',
      'a turn that ended at a limit',
      'a turn that got no answer from the service',
      'work that went with its process',
      '"Go on"',
      'a kill',
    ],
  ],
])('seed %i, %i steps', { timeout: 60_000 }, async (seed, many, kinds) => {
  const { wrong, steps, kills, work, counts } = await teamTrial(await tempFolder(), seed, many, {
    leads: 2,
    each: 2,
  });
  expect(
    { wrong, missing: trialCount.empty(counts, kinds) },
    `seed ${String(seed)}\n${steps.join('\n')}`,
  ).toEqual({ wrong: [], missing: [] });
  expect(kills).toBeGreaterThan(1);
  // Those of the ending are not in it: a team that stood still before proves nothing.
  expect(work.wakes).toBeGreaterThan(5);
});
