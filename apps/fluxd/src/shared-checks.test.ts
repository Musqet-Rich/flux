import { expect, test } from 'vitest';

import { sharedChecks } from '../../../packages/pretend-fluxd/src/index.ts';
import { benchAgent } from '../test/bench-agent.ts';
import { checkWith } from '../test/check-with.ts';
import { lateStop } from '../test/late-stop.ts';
import { runs } from '../test/runs.ts';

// The checks that the pretend fluxd passes too, with the scripted agent, which does all that an agent
// can do for Flux. With Pi they run in `shared-checks-pi.test.ts`.
test.each(checkWith.all)(
  '$section: $name',
  async (check) => {
    const done = checkWith.run(check, 'claude', runs(benchAgent()));
    await expect(done).resolves.toBeUndefined();
  },
  checkWith.atMost,
);

test.each(checkWith.all.filter(({ name }) => name.startsWith('a message given twice')))(
  '$name, also if the stop comes late',
  async (check) => {
    const done = checkWith.run(check, 'claude', runs(benchAgent()), lateStop);
    await expect(done).resolves.toBeUndefined();
  },
  checkWith.atMost,
);

test('only checks that exist are left out', () => {
  const { notYet } = checkWith;
  expect(sharedChecks.map(({ name }) => name)).toEqual(expect.arrayContaining(notYet));
  expect(notYet).toHaveLength(6);
});
