// @full-writes
import { expect, test } from 'vitest';

import { killedUpdate } from '../../test/killed-update.ts';
import { placeRelease } from './place-release.ts';

// An update is killed ahead of each step that it takes on the disk. The next one goes through, and clears
// up. `killed-update-start.test.ts` counts the steps.

test.each(killedUpdate.steps)('goes on after a kill ahead of step %i', async (step) => {
  const { fluxd, signal } = await killedUpdate.at(step);
  expect(signal).toBe('SIGKILL');
  fluxd.publish('3.0.0-rc.4');
  const placing = await placeRelease(await fluxd.order());
  expect.assert(placing.ok);
  expect(await placing.placed.switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).toContain('current 3.0.0-rc.4 ');
  expect(fluxd.names().filter((name) => name.startsWith('.'))).toEqual([]);
});
