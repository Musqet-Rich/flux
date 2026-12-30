import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';

// `journey-order.test.ts` in short, with a finger and on a screen as narrow as that of a phone.

const { startInRepo, remove } = steps;

const titles = (page: Page, count: number): Promise<string[]> => page.texts('.row b', count);

const useContext = async (page: Page): Promise<void> => {
  await page.press('Details');
  await page.press('Context');
  await page.press('Compact now');
  await page.press('Back to the chat');
  await page.shows('The context was compacted, from 2,000 to 500 tokens.');
  await page.press('Details');
  await page.press('Clear the context');
  await page.decide('Yes, clear it');
  await page.press('Session');
  await page.shows('$0.02 at API prices');
  await page.press('Remove worktree…');
  await page.decide('Remove');
  await page.shows('The worktree was removed.');
  await page.press('Back to the chat');
  await page.shows('The context was cleared.');
};

await test('sessions are put in order with a phone', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'phone');
  const { page, repo } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('the context is compacted and cleared, and the worktree removed');
  await startInRepo(page, repo, 'the first job');
  await useContext(page);

  t.diagnostic('a tap on what slides past does nothing');
  await page.slip('Back', 'Search');
  assert.deepEqual(await page.texts('dialog', 0), []);

  t.diagnostic('a second session is started, and one is moved');
  await startInRepo(page, repo, 'the second job');
  await page.press('Back');
  // The one that was open was held among those that work, though it counts as done.
  await page.texts('section:first-of-type .row b', 2);
  const [first = '', second = ''] = await titles(page, 2);
  await page.press(`More for ${first}`);
  await page.press('Move down');
  await page.shows(`${first} is now 2 of 2`);
  await world.restart();
  assert.deepEqual(await titles(page, 2), [second, first]);

  t.diagnostic('it is deleted, and brought back');
  await remove(page, 'the first job');
  await world.restart();
  assert.deepEqual(await titles(page, 1), ['the second job']);
  await page.press('Recently deleted');
  await page.press('Bring back the first job');
  await page.press('the first job');
  await page.shows('re: the first job');
  await page.shows('The context was cleared.');
});
