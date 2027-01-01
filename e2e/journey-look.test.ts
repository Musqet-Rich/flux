import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import type { World } from './test/begin.ts';
import { begin } from './test/begin.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';

// What an agent has made is looked at, as `whole-path.test.ts` with the built parts and a scripted
// agent.

const { send, chatOf, startInRepo } = steps;

const useTerminal = async (page: Page): Promise<void> => {
  await page.press('Terminal');
  const plan = "mkdir notes && echo '# The plan' > notes/plan.md";
  const colours = String.raw`printf '\033[31mred\033[0m and plain\n'`;
  await page.write('Command', `${plan} && ${colours}`);
  await page.press('Run');
  await page.shows('red and plain');
  assert.deepEqual(await page.texts('.term pre span', 1), ['red']);
};

const looksIntoFolder = async (page: Page): Promise<void> => {
  await page.press('Files');
  await page.press('notes');
  await page.press('plan.md');
  await page.shows('The plan');
  await page.press('All files');
  await page.press('Up from notes');
  await page.shows('readme.md');
};

const table = 'planet,moons\nMars,2\nJupiter,97\n';

const looksAtSent = async ({ page, box }: World): Promise<void> => {
  const [line = ''] = await page.texts('.sent-file', 1);
  assert.match(line, /planets\.csv[^]*As you asked/u);
  // The one place that has it, but for that of the agent itself.
  const kept = join(box.env['FLUXD_DATA'] ?? '', 'files', 'planets.csv');
  assert.equal(await readFile(kept, 'utf8'), table);
  assert.equal(await page.download('A file for you: planets.csv', 'planets.csv'), table);
  await page.shows('Downloaded.');
  await page.press('Files');
  await page.press('planets.csv');
  await page.shows('Jupiter,97');
  await page.press('All files');
};

const findsOldMessage = async (page: Page): Promise<void> => {
  await page.sees('.ag', 'That was all.');
  // Of the 50 entries that are loaded at first 35 are messages. More come only once somebody scrolls up.
  assert.ok(!(await chatOf(page, 30)).join('\n').includes('the blue door'), 'it is not far away');
  await page.press('Search');
  await page.write('Search sessions', 'blue door');
  await page.press('re: remember the blue door');
  await page.sees('.ag', 're: remember the blue door');
};

await test('what an agent has made is looked at', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'wide');
  const { page, repo } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a command with colours is run in the worktree');
  await startInRepo(page, repo, 'the first words');
  await useTerminal(page);

  t.diagnostic('its folder is looked into');
  await looksIntoFolder(page);

  t.diagnostic('the agent gives a file');
  await send(page, 'table of the planets');
  await page.shows('I sent you the table.');
  await looksAtSent(world);

  t.diagnostic('a message from long ago is found');
  await send(page, 'remember the blue door');
  await page.shows('re: remember the blue door');
  await send(page, 'count for me');
  await page.shows('That was all.');
  await page.reload();
  await findsOldMessage(page);

  t.diagnostic('fluxd is started again, and all of it is there');
  await world.restart();
  await findsOldMessage(page);
  await looksAtSent(world);
});
