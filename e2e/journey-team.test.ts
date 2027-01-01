import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { World } from './test/begin.ts';
import { begin } from './test/begin.ts';
import { madeUpGithub } from './test/made-up-github.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';
import { teamSteps } from './test/team-steps.ts';

// A Director, a Lead and two Builders, whose agents use the tools of Flux. Flux wakes a manager again
// only after two minutes, so each is waited for once in here, and hears the rest as the operator writes to it.

const { send } = steps;

const orders = (repo: string): string => `Have the shop made.
open: Shop
  Make the shop with two Builders.
  open: Basket, in ${repo}
    Make the basket.
    publish: https://github.com/team/web/pull/12
    report: done, none
      The basket works.
  open: Colours, in ${repo}
    Choose the colours.
    report: question, manager
      Red or blue?
  when woken:
    The basket is done, and the colours need a word.
    report: question, operator
      Should the shop be red or blue?
when woken:
  The shop waits for a word about its colours.`;

const decision = `Blue.
tell: Colours
  Make it blue.
  report: done, none
    The shop is blue.`;

const answer = async ({ page, look }: World): Promise<void> => {
  await page.press('Shop');
  // One wake brings what came within five seconds, so on a busy machine the second report comes later.
  await page.shows('Flux: ');
  await look('lead');
  await send(page, decision);
  await page.hides('1 needs you');
  await page.press('Colours');
  await page.shows('re: Make it blue.');
  await page.shows('Overview');
  await look('builder');
  await page.press('Basket');
  await page.shows('#12');
};

// The box says what the session has cost only once this part is open, and that moves nothing.
const makeDirector = async (page: Page): Promise<void> => {
  await page.press('Session');
  const top = await page.topOf('Make it the Director');
  await page.shows('at API prices');
  assert.equal(await page.topOf('Make it the Director'), top);
  await page.press('Make it the Director');
  await page.shows('Have no Director');
};

await test('a team does a job, and asks once', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'wide');
  const { page, box, repo, look } = world;
  await madeUpGithub(box.folder);

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a session is made the Director');
  await teamSteps.start(page, 'the first job');
  await makeDirector(page);

  t.diagnostic('it opens a Lead, and that opens two Builders');
  await send(page, orders(repo));
  await page.shows('Team of 3');

  t.diagnostic('the question comes up to the operator');
  await page.shows('1 needs you');
  await steps.answers(page, 'The shop waits for a word');
  await look('director');
  await page.press('Team of 3');
  await page.sees('.row .s', 'Should the shop be red or blue?');
  // It asks its Lead, and nobody else has to see to it.
  await page.sees('.row .s', 'Red or blue?');
  // The open one has finished, so it stands where it is counted.
  await page.sees('.gh.hot span', '1');
  await page.sees('.gh.hot + ul .row.sel', 'the first job');
  await look('list');

  t.diagnostic('the operator answers, and it goes down');
  await answer(world);

  t.diagnostic('the Lead reads the last report, and reports');
  await page.press('Shop');
  await send(page, 'How does it stand?\nread:\nreport: done, none\n  The shop is done.');
  await page.shows('re: How does it stand?');

  t.diagnostic('the Lead is settled with its Builders');
  // The details have a button of that name too. The one below the chat comes once the turn is over.
  await page.shows('Finished. Nothing more to do here?');
  await page.press('Settle');
  await look('settle');
  await page.decide('Settle with its 2 Builders');
  await page.shows('Settled: “Shop” and its 2 Builders.');
  // On the button that the window was opened from, which does the opposite now.
  await page.isAt('Bring back');
  await page.hides('Team of');
  await page.press('Undo');
  await page.shows('Team of 3');
  const read = await box.read();
  assert.equal(new Set(read.map(({ session }) => session)).size, 4);
});
