import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import { steps } from './test/steps.ts';
import { teamSteps } from './test/team-steps.ts';

// fluxd is killed in the middle of the work of a team, while nobody looks.

const orders = `Have the garden dug.
open: Garden
  Dig it with two Builders.
  open: Beds
    work on the beds
  open: Paths
    Lay the paths.
    report: done, none
      The paths are laid.
  when woken:
    The paths are there.
when woken:
  The garden is under way.`;

await test('a team goes on after its box was killed', { timeout: 120_000 }, async (t) => {
  const { page, box, crash, look } = await begin(t, 'wide');

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a team at work');
  await teamSteps.start(page, 'the first job');
  await teamSteps.makeDirector(page);
  await steps.send(page, orders);
  await page.press('Team of 3');
  await page.press('Beds');
  await page.shows('begun: work on the beds');
  await page.press('Garden');
  await steps.answers(page, 'The paths are there.');

  t.diagnostic('killed, and opened again');
  await crash();
  await page.shows('Team of 3');
  await page.press('Garden');
  await steps.answers(page, 'The paths are there.');
  await page.press('Beds');
  // It is told what became of its work, and to look first.
  await steps.answers(page, 're: ');
  await look('killed');

  t.diagnostic('nothing twice, and nothing lost');
  assert.deepEqual(await page.texts('nav .row b', 4), ['the first job', 'Garden', 'Beds', 'Paths']);
  const read = await box.read();
  const all = read.map(({ session, text }) => `${session} ${text}`);
  assert.deepEqual([...new Set(all)], all);
  assert.equal(read.filter(({ text }) => text.endsWith('work on the beds')).length, 1);
  assert.equal(read.filter(({ text }) => text.includes('> The paths are laid.')).length, 1);
  assert.equal(new Set(read.map(({ session }) => session)).size, 4);
});
