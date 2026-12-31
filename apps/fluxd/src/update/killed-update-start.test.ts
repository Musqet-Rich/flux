// @full-writes
import { expect, test } from 'vitest';

import { killedUpdate } from '../../test/killed-update.ts';

// An update is killed ahead of each step that it takes on the disk. Whatever starts after that is the
// old version or the new one, and whole. `killed-update-next.test.ts` has the update after that.

test('it takes that many steps, and is done after them', async () => {
  const { fluxd, said, signal } = await killedUpdate.at(0);
  expect({ said, signal }).toEqual({ said: `${String(killedUpdate.count)}\n`, signal: null });
  expect((await fluxd.start()).out).toContain('fluxd 3.0.0-rc.3,');
});

test.each(killedUpdate.steps)('starts after a kill ahead of step %i', async (step) => {
  const { fluxd, signal } = await killedUpdate.at(step);
  expect(signal).toBe('SIGKILL');
  const started = await fluxd.start();
  expect(started).toMatchObject({ code: 0, error: '' });
  expect(started.out).toMatch(/^fluxd 3\.0\.0-rc\.[23],/u);
});
