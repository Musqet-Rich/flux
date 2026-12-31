import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import { steps } from './test/steps.ts';
import { teamSteps } from './test/team-steps.ts';

// The account of a team is used up in the middle of its work, and another one is there after a while. That
// the same one goes on by itself after its time is a matter of hours, and stands in the tests of fluxd.

const orders = `Have the wall built.
open: Wall
  Build it.
  open: Bricks
    limit`;

await test('a team waits for an account, and goes on', { timeout: 120_000 }, async (t) => {
  const { page, box, look } = await begin(t, 'phone');

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('the account is used up');
  await teamSteps.start(page, 'the first job');
  await page.press('Details');
  await teamSteps.makeDirector(page);
  await page.press('Back to the chat');
  await steps.send(page, orders);
  await page.press('Back');
  await page.press('Team of 2');
  await page.press('Bricks');
  await page.shows('The account is used up. It continues on ');
  await look('used-up');
  // That does not make it any less used up.
  await page.decide('Look again');

  t.diagnostic('the rest of the team waits too');
  await page.press('Back');
  await page.press('Wall');
  await steps.send(page, 'How is the wall?');
  await page.shows('The account is used up. It continues on ');
  await look('waits');

  t.diagnostic('another account, and all go on');
  await box.signIn('else@example.com');
  await page.decide('Look again');
  await page.shows('The one you pick is then the account of every session on this box.');
  await look('other-account');
  await page.decide('Use else@example.com');
  await page.shows('re: How is the wall?');
  await page.press('Back');
  await page.press('Bricks');
  await steps.answers(page, 're: ');
  await look('goes-on');
  const read = (await box.read()).map(({ session, text }) => `${session} ${text}`);
  assert.deepEqual([...new Set(read)], read);
  assert.equal(read.filter((text) => text.endsWith('How is the wall?')).length, 1);
});
