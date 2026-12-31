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
    3068,
    12,
    [
      'a sleep',
      'an order to several',
      'an order only to be known',
      'another Director',
      'a wait for a pull request',
      'a restart within a limit',
      'clearing',
      'an order that clears the context',
      'an order',
      'a word in the queue',
      'a word that steers',
      'a turn that ended at a limit',
    ],
  ],
  [
    3027,
    11,
    [
      'compacting',
      'an order taken back',
      'a turn that a kill cut',
      'a Stop by the operator',
      'a death at rest',
      'a turn of its own',
      'work that went with its process',
      '"Go on"',
      'a kill',
    ],
  ],
  [
    1082,
    11,
    [
      'an order that comes to nothing',
      '"Go on" for the last of the row',
      'a limit of one while others work on',
      'a turn that got no answer from the service',
      'a crash in a turn of its own',
      'crashes in its own turns, at once, while a message waits for its files',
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
