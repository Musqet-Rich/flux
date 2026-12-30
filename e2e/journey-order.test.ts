import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { test } from 'node:test';

import type { World } from './test/begin.ts';
import { begin } from './test/begin.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';

// Keeping order among sessions, as `whole-path.test.ts` with the built parts and a scripted agent.

const { send, chatOf, startInRepo, remove } = steps;

const titles = (page: Page, count: number): Promise<string[]> => page.texts('.row b', count);

const move = async (page: Page): Promise<string[]> => {
  // The one that is open is held among those that work, though it counts as done, until it is left.
  await page.press('the first job');
  await page.texts('section:first-of-type .row b', 2);
  const [first = '', second = ''] = await titles(page, 2);
  await page.press(`More for ${first}`);
  await page.press('Move down');
  await page.shows(`${first} is now 2 of 2`);
  const moved = [second, first];
  assert.deepEqual(await titles(page, 2), moved);
  return moved;
};

// Two cents for each answer of the scripted agent. What it holds it counts anew once fluxd was
// started again.
const compact = async (page: Page): Promise<void> => {
  await page.press('Session');
  await page.shows('$0.02 at API prices');
  await send(page, 'more');
  await page.shows('$0.04 at API prices');
  await page.press('Context');
  await page.write('What it must not forget', 'the plan');
  await page.press('Compact now');
  await page.shows('The context was compacted, from 2,000 to 500 tokens.');
};

const clear = async (page: Page): Promise<void> => {
  await page.press('Clear the context');
  await page.decide('Yes, clear it');
  await page.shows('The context was cleared.');
  await send(page, 'again');
  await page.shows('re: again');
  await page.shows('2,000 tokens');
  await page.shows('$0.06 at API prices');
};

const removeWorktree = async ({ page, box }: World): Promise<void> => {
  const { folder = '' } = (await box.read()).find(({ text }) => text === 'more') ?? {};
  assert.ok((await stat(folder)).isDirectory());
  await page.press('Remove worktree…');
  await page.decide('Remove');
  await page.shows('The worktree was removed.');
  await assert.rejects(stat(folder), { code: 'ENOENT' });
};

await test('sessions are put in order, and put away', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'wide');
  const { page, repo } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('two sessions are started, and one is moved');
  await startInRepo(page, repo, 'the first job');
  await page.press('New');
  await page.write('Message', 'the second job');
  await page.press('Start');
  await page.shows('re: the second job');
  const moved = await move(page);
  await world.restart();
  assert.deepEqual(await titles(page, 2), moved);

  t.diagnostic('the context is compacted, and then cleared');
  await page.press('the first job');
  await page.shows('re: the first job');
  await compact(page);
  const told = (await world.box.read()).map(({ text }) => text);
  const isTold = told.some((text) => text.startsWith('/compact') && text.endsWith('the plan'));
  assert.ok(isTold, 'the agent was not told what it must not forget');
  await clear(page);

  t.diagnostic('the worktree is removed');
  await removeWorktree(world);
  const chat = await chatOf(page, 10);

  t.diagnostic('it is deleted, and brought back');
  await remove(page, 'the first job');
  await world.restart();
  assert.deepEqual(await titles(page, 1), ['the second job']);
  await page.press('Recently deleted');
  await page.press('Bring back the first job');
  await page.press('the first job');
  assert.deepEqual(await chatOf(page, chat.length), chat);
  await page.press('Session');
  await page.shows('$0.06 at API prices');
});
