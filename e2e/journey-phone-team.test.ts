import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { World } from './test/begin.ts';
import { begin } from './test/begin.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';
import { teamSteps } from './test/team-steps.ts';

// A team as in `journey-team.test.ts`, seen and led from a phone.

const { send } = steps;

const orders = `Have the house painted.
open: House
  Paint it with two Builders.
  open: Doors
    wait until somebody stops you
  open: Walls
    Paint the walls.
    report: done, none
      The walls are white.
  when woken:
    The walls are done.`;

// To the Lead, that asks for more than it may have and is told so.
const third = `One more.
open: Roof
  Paint the roof.`;

const toAll = `Tell them.
tell: all
  Mind the dog.
  report: done, none
    I mind the dog.`;

const seesTeam = async ({ page, look }: World): Promise<void> => {
  await page.press('Back');
  await page.press('Team of 3');
  await page.sees('.row b', 'Doors');
  await look('list');
  await page.press('Doors');
  await page.shows('From the Lead House:');
  await page.shows('begun: wait');
  await page.press('Back');
  // Still unfolded.
  await page.sees('.row b', 'Doors');
};

const stopWithMessage = async (page: Page): Promise<void> => {
  await page.write('Message', 'Use white.');
  await page.press('Queue instead');
  await page.shows('Waits for its turn.');
  await page.press('Stop');
  await page.shows('Stopped by you');
  await page.shows('Held until you write or send it.');
};

// Its role, and the way to its Lead.
const toLead = async (page: Page): Promise<void> => {
  await page.press('Details');
  // The part about the session is still open from the last time.
  assert.ok((await page.texts('.details .kv dd', 5)).includes('Builder'));
  await page.press('House');
  await page.shows('not sent. The operator stopped it.');
};

const limitTeams = async ({ page, look }: World, most: string): Promise<void> => {
  await page.press('Settings');
  await page.press('Defaults');
  await page.write('Open Leads, and Builders per Lead', most);
  await page.press('Save');
  await look('defaults');
  await page.press('Close settings');
  await page.press('House');
  await send(page, third);
  await page.shows('Nothing was opened. Open Builders under you: 2 of at most 2.');
};

await test('a team is led from a phone', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'phone');
  const { page, look } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a team is made by one message');
  await teamSteps.start(page, 'the first job');
  await page.press('Details');
  await teamSteps.makeDirector(page);
  await look('details');
  await page.press('Back to the chat');
  await send(page, orders);
  await page.shows('re: Have the house painted.');
  await look('director');

  t.diagnostic('the team is seen, and one of it opened');
  await seesTeam(world);

  t.diagnostic('a Builder is stopped with a message of the operator waiting');
  await page.press('Doors');
  await look('builder');
  await stopWithMessage(page);
  await look('held');

  t.diagnostic('its Lead writes to all, and leaves it');
  await page.press('Back');
  await page.press('House');
  await page.shows('Flux: ');
  await send(page, toAll);
  await page.shows('not sent. The operator stopped it.');
  await look('lead');

  t.diagnostic('what was held is sent, and the Builder reads it');
  await page.press('Back');
  await page.press('Doors');
  await page.press('Send now');
  await page.shows('re: Use white.');
  await page.hides('Held until you write or send it.');
  await toLead(page);

  t.diagnostic('no more Builders than the settings allow');
  await page.press('Back');
  await limitTeams(world, '2');
  // Nothing came to anybody twice.
  const read = (await world.box.read()).map(({ session, text }) => `${session} ${text}`);
  assert.deepEqual([...new Set(read)], read);
  assert.equal(read.filter((text) => text.endsWith('Use white.')).length, 1);
});
