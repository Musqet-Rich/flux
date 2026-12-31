import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import { steps } from './test/steps.ts';
import { teamSteps } from './test/team-steps.ts';

// Another session becomes the Director, and knows what the one before it knew.

const { send } = steps;

const orders = `Have the shop made.
note:
  The shop is to be blue.
open: Shop
  Make the shop.
  report: done, none
    The shop is made.
when woken:
  The shop is there.`;

await test('another session takes the team over', { timeout: 120_000 }, async (t) => {
  const { page, box, look } = await begin(t, 'wide');

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a Director with a Lead, that has reported');
  await teamSteps.start(page, 'the first job');
  await teamSteps.makeDirector(page);
  await send(page, orders);
  await steps.answers(page, 'The shop is there.');

  t.diagnostic('another one takes over');
  await teamSteps.start(page, 'the second job');
  await page.press('Make it the Director…');
  await page.shows(
    '“the first job” becomes an ordinary session, and the Leads report to the new one.',
  );
  await look('take-over');
  await page.decide('Make it the Director');
  await page.shows('“the second job” is the Director now.');

  t.diagnostic('it knows the team, the notes and the last report, and leads on');
  await send(page, 'Go on.\ntell: Shop\n  Paint it.');
  await page.shows('re: Go on.');
  await page.press('Team of 1');
  await page.press('Shop');
  await page.shows('re: Paint it.');
  await look('taken-over');
  const read = await box.read();
  const [handed = '', ...more] = read
    .map(({ text }) => text)
    .filter((text) => text.includes('Go on.'));
  assert.deepEqual(more, []);
  assert.match(handed, /the notes of the Director before you/u);
  assert.match(handed, /^> The shop is to be blue\.$/mu);
  assert.match(handed, /^> The shop is made\.$/mu);

  t.diagnostic('the one before it is an ordinary session, that hears of it');
  await page.press('the first job');
  await send(page, 'And you?');
  await page.shows('re: And you?');
  await page.shows('The agent was told that it has no role in a team any more.');
});
