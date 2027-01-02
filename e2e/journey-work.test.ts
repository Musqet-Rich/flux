import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { test } from 'node:test';

import type { World } from './test/begin.ts';
import { begin } from './test/begin.ts';
import { madeUpPicture } from './test/made-up-picture.ts';
import type { Page } from './test/page.ts';
import { steps } from './test/steps.ts';

// A day of work with one agent, as `whole-path.test.ts` with the built parts and a scripted agent.

const { send, chatOf, startInRepo, readsOn } = steps;

const showsReport = async (page: Page): Promise<void> => {
  assert.deepEqual(await page.texts('.ag h1, .ag h2, .ag h3', 1), ['Report']);
  // A later answer has a list too.
  const items = await page.texts('.ag li', 2);
  assert.deepEqual(items.slice(0, 2), ['the first one', 'the second one']);
  assert.deepEqual(await page.texts('.ag td', 2), ['one', 'done']);
};

const sendPicture = async ({ page, box }: World): Promise<void> => {
  await page.give('Attach files', await madeUpPicture(box.folder));
  await page.shows('look.png');
  await send(page, 'look at this');
  await page.shows('re: look at this');
  await page.shows('(pictures: 1)');
  await page.press('Open look.png');
  await page.press('Close');
};

const steer = async (page: Page): Promise<void> => {
  await send(page, 'work until I say more');
  await page.shows('begun: work until I say more');
  await send(page, 'to the left');
  await page.shows('begun: work until I say more, and then: to the left');
};

const changeModel = async (page: Page): Promise<void> => {
  await page.press('Session');
  await page.choose('Model', 'Small');
  await page.shows('Chosen for this session.');
  await send(page, 'three');
  await page.shows('re: three');
  await page.shows('The last answer came from Small 1.');
};

const answerQuestion = async (page: Page): Promise<void> => {
  await send(page, 'ask me something');
  await page.sees('.row .s', 'Which one do you want?');
  await send(page, 'blue');
  await page.shows('re: blue');
};

// The first message, which is the one that Reply stands below first. The scripted agent says again all that it
// was given.
const answerEarlier = async (page: Page): Promise<void> => {
  await page.press('Reply');
  await page.isAt('Message');
  await page.sees('.comp .reply', 'In reply to your own message');
  await page.write('Message', 'is that all');
  // As with F5. Nothing of it is lost, and it is sent from the next page.
  await page.reload();
  await page.sees('.comp .reply', 'In reply to your own message');
  await page.press('Send');
  await steps.answers(page, "re: In reply to the operator's own earlier message:");
  await steps.answers(page, 'is that all');
  await page.press('In reply to your own message');
  await page.sees('.found-item', 'show me a report');
};

// What a tool did is asked of fluxd, and only then.
const seesTools = async (page: Page): Promise<void> => {
  await page.press('This turn used 1 tool');
  await page.press('Write');
  await page.shows('File created: made.txt');
  const texts = await page.texts('.did .lines', 2);
  assert.deepEqual(
    texts.map((text) => text.trim()),
    ['file_path: made.txt\ncontent: one\ntwo', 'File created: made.txt'],
  );
  await page.press('This turn used 1 tool');
  await page.lacks('.steps');
};

const isStillChosen = async (page: Page): Promise<void> => {
  await page.press('Overview');
  await page.press('Session');
  await page.shows('Chosen for this session.');
};

const seesChanges = async (page: Page): Promise<void> => {
  await page.press('Changes');
  await page.press('made.txt');
  const [lines = ''] = await page.texts('.diff', 1);
  assert.match(lines, /one\s[^]*two/u);
};

await test('a day of work with one agent', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'wide');
  const { page, box, repo } = world;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('a session is started in a repo that has to be cloned');
  await startInRepo(page, repo, 'show me a report');
  await showsReport(page);

  t.diagnostic('a picture is sent');
  await sendPicture(world);

  t.diagnostic('the agent is told more in the middle of its work');
  await steer(page);

  t.diagnostic('another model answers');
  await changeModel(page);

  t.diagnostic('a question is answered');
  await answerQuestion(page);

  t.diagnostic('an earlier message is answered');
  await answerEarlier(page);

  t.diagnostic('a file is written, in the worktree and nowhere else');
  await send(page, 'write it down');
  await page.shows('changed 1 file');
  await seesTools(page);
  await seesChanges(page);
  const folders = new Set((await box.read()).map(({ folder }) => folder));
  assert.equal(folders.size, 1);
  const [folder = ''] = folders;
  // The clone that it was made from lies elsewhere in the folder of this test.
  assert.ok(folder.startsWith(join(box.folder, 'data', 'worktrees', sep)), folder);
  assert.equal(await readFile(join(folder, 'made.txt'), 'utf8'), 'one\ntwo\n');

  t.diagnostic('fluxd is started again, and all of it is there');
  const before = await chatOf(page, 17);
  await world.restart();
  // A picture is fetched when it comes in sight.
  await page.reach('.pic');
  assert.deepEqual(await chatOf(page, before.length), before);
  await showsReport(page);
  await seesTools(page);
  await seesChanges(page);
  await isStillChosen(page);

  t.diagnostic('a turn ends while somebody reads what a tool did');
  await readsOn(page, repo, box.letGo);
});
