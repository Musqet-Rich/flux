import { expect, test } from 'vitest';

import { givingWorld, minute } from '../../test/giving-world.ts';

// A running box finds by itself that a Lead gets nothing, and has its Director told (6-director, 3.7).
test('the Director of a running box is told once of a Lead that gets nothing', async () => {
  const { box, boss, lead, state, report, pass, read, wakes, woken } = await givingWorld();
  state(boss);
  state(lead, { run: 'needs_you', why: 'context_full' });
  report('one');
  for (let at = 0; at < 29; at += 1) pass(minute);
  expect(wakes(boss)).toEqual([]);
  for (let at = 0; at < 3; at += 1) pass(minute);
  await woken(1, boss);
  for (let at = 0; at < 60; at += 1) pass(minute);
  expect(wakes(boss)).toMatchObject([{ status: 'given', stuck: [{ id: lead }] }]);
  expect(wakes(lead)).toEqual([]);
  expect(read.filter((text) => text.includes('its context is full'))).toHaveLength(1);
  expect(box().troubles).toEqual([]);
});
