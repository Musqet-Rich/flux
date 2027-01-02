import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin } from './test/begin.ts';
import { madeUpPicture } from './test/made-up-picture.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';

// `journey-work.test.ts` in short, with a finger and on a screen as narrow as that of a phone.

const { send, chatOf, startInRepo, readsOn } = steps;

const useDetails = async (page: Page): Promise<void> => {
  await page.press('Details');
  await page.press('Session');
  await page.choose('Model', 'Small');
  await page.shows('Chosen for this session.');
  await page.press('Changes');
  await page.press('made.txt');
  await page.press('All files');
  await page.press('Terminal');
  await page.write('Command', "printf '\\033[31mred\\033[0m\\n'");
  await page.press('Run');
  assert.deepEqual(await page.texts('.term pre span', 1), ['red']);
  await page.press('Back to the chat');
};

await test('a day of work with a phone', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'phone');
  const { page, box, repo } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a session is started, and a picture sent');
  await startInRepo(page, repo, 'show me a report');
  await page.give('Attach files', await madeUpPicture(box.folder));
  await page.shows('look.png');
  await send(page, 'look at this');
  await page.shows('re: look at this');
  await page.shows('(pictures: 1)');

  t.diagnostic('a file is written, and the details used');
  await send(page, 'write it down');
  await page.shows('changed 1 file');
  await page.press('This turn used 1 tool');
  await page.press('Write');
  await page.shows('File created: made.txt');
  await page.press('This turn used 1 tool');
  await useDetails(page);

  t.diagnostic('a file that the agent gives is downloaded');
  await send(page, 'table of the planets');
  const table = await page.download('A file for you: planets.csv', 'planets.csv');
  assert.equal(table, 'planet,moons\nMars,2\nJupiter,97\n');

  t.diagnostic('a question is answered from the list');
  await send(page, 'ask me something');
  await page.shows('Which one do you want?');
  await page.press('Back');
  await page.sees('.row .s', 'Which one do you want?');
  await page.press('show me a report');
  await send(page, 'blue');
  await page.shows('re: blue');

  t.diagnostic('fluxd is started again, and all of it is there');
  // All of them: the list says the last answer too, maybe before the chat does.
  const before = await chatOf(page, 15);
  await world.restart();
  // A picture is fetched when it comes in sight.
  await page.reach('.pic');
  assert.deepEqual(await chatOf(page, before.length), before);

  t.diagnostic('a turn ends while somebody reads what a tool did');
  await page.press('Back');
  await readsOn(page, repo, box.letGo);
});
