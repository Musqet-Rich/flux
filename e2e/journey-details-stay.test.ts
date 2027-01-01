import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import { steps } from './test/steps.ts';

// The first answer is held back until the details are open. Which model it came from and what it has cost
// are known only then, and a button below that must not move away under a finger.
await test('a turn ends, and “Make it the Director” stays', { timeout: 120_000 }, async (t) => {
  const { page } = await begin(t, 'wide');
  await page.press('New');
  await page.write('Message', 'work on the first job');
  await page.press('Start');
  await page.shows('begun: work on the first job');

  await page.press('Session');
  await page.shows('Not known yet');
  const top = await page.topOf('Make it the Director');
  await steps.send(page, 'go on');
  await page.shows('The last answer came from');
  await page.shows('at API prices');
  assert.equal(await page.topOf('Make it the Director'), top);
});
