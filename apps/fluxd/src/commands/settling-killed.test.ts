// @full-writes
import { expect, test } from 'vitest';

import { settledWorld } from '../../test/settled-world.ts';

test('killed right after the mark, the next fluxd ends what was left', async () => {
  const world = await settledWorld();
  const { box, session, place, ended, again } = world;
  place('settled');
  await box.sessions.close();
  const before = ended.length;
  const next = await again();
  await next.until(() => next.state(session)?.background === null);
  expect(ended.slice(before)).toEqual([session]);
  expect(next.bodies('turn.ended', session)).toHaveLength(1);
  expect(box.troubles).toEqual([]);
});
