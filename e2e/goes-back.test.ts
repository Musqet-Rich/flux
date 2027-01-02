import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';

import { steps } from './test/steps.ts';
import { type UpdatedBox, updatedBox } from './test/updated-box.ts';

// A box whose sessions have worktrees is updated, goes back, and is updated again, as a person sees it in the
// app of this checkout. For a candidate, `FLUXD_BEFORE` is the folder with the files of the one before it, as
// they are published. Without it both versions are this build, and only what holds between any two is seen.

const limit = { timeout: 120_000 };

// What fluxd keeps beside a worktree that it has locked.
const noteOf = (folder: string): string => join(dirname(folder), `.repo-${basename(folder)}`);

const hasStaged = ({ git }: UpdatedBox, folder: string): void => {
  assert.match(git(folder, 'status', '--short'), /^A {2}made\.txt$/mu);
};

// The app is there before the box is updated, so it has to get on with the older one.
const writesFile = async (
  { page, git }: UpdatedBox,
  job: string,
  folder: string,
): Promise<void> => {
  await page.press(job);
  await steps.send(page, 'write it down');
  await page.shows('It is in made.txt.');
  await page.press('This turn used 1 tool');
  await page.press('Write');
  await page.shows('File created: made.txt');
  git(folder, 'add', 'made.txt');
};

// Asked before, and now answered with a yes.
const removes = async ({ page }: UpdatedBox, folder: string): Promise<void> => {
  await page.shows('The work in it is safe elsewhere, so it can go.');
  await page.decide('Remove');
  await page.shows('The worktree was removed.');
  assert.ok(!existsSync(folder), 'its folder is still there');
};

// A version that does not know why it is locked leaves it alone, until the person unlocks it as the guide says.
const unlocks = async ({ page, git }: UpdatedBox, folder: string): Promise<void> => {
  await page.shows('It has to stay. Somebody locked it with "git worktree lock".');
  assert.ok(existsSync(folder));
  git(folder, 'worktree', 'unlock', folder);
  await page.press('Close');
  await page.press('Remove worktree…');
};

await test('every session goes on in its worktree, there and back', limit, async (t) => {
  const box = await updatedBox(t);
  const { page, update, goBack, start, tell, locked } = box;
  const [first, second] = [await start('the first job'), await start('the second job')];
  const isLocking = locked().length > 0;
  await writesFile(box, 'the first job', first);

  t.diagnostic('the later version goes on with both, and has locked them');
  await update();
  assert.equal(await tell('the first job', 'one, later'), first);
  assert.equal(await tell('the second job', 'two, later'), second);
  assert.deepEqual(locked(), [first, second].toSorted());
  hasStaged(box, first);
  const third = await start('the third job');

  t.diagnostic('the version before goes on with all three');
  await goBack();
  assert.equal(await tell('the first job', 'one, back'), first);
  assert.equal(await tell('the third job', 'three, back'), third);
  assert.equal(await tell('the second job', 'two, back'), second);
  hasStaged(box, first);

  t.diagnostic('there a worktree can be removed');
  await page.press('Session');
  await page.press('Remove worktree…');
  if (!isLocking) await unlocks(box, second);
  await removes(box, second);

  t.diagnostic('the later version goes on with the rest, and removes one that it had locked');
  await update();
  assert.equal(await tell('the first job', 'one, again'), first);
  assert.equal(await tell('the third job', 'three, again'), third);
  assert.deepEqual(locked(), [first, third].toSorted());
  assert.ok(!existsSync(noteOf(second)), 'it still has a note of the one that is gone');
  // That part of the page is still open.
  await page.press('Remove worktree…');
  await removes(box, third);
});

await test('a locked folder that is deleted by hand after the way back', limit, async (t) => {
  const { page, update, goBack, start, tell, git, locked } = await updatedBox(t);
  const other = await start('the other job');
  await update();
  const folder = await start('the job');
  const branch = git(folder, 'branch', '--show-current').trim();
  await writeFile(join(folder, 'done.txt'), 'x\n');
  git(folder, 'add', 'done.txt');
  git(folder, 'commit', '--quiet', '-m', 'Done');
  const commit = git(folder, 'rev-parse', 'HEAD');
  await goBack();
  assert.ok(locked().includes(folder));

  // The next message is enough to go on, in a new worktree, and the chat names its branch. What was committed
  // is still on the one from before.
  await rm(folder, { recursive: true });
  const next = await tell('the job', 'go on');
  const its = git(next, 'branch', '--show-current').trim();
  assert.equal(its, `${branch}-2`);
  await page.shows(`This session has a folder of its own, on the branch "${its}".`);
  assert.equal(git(other, 'rev-parse', branch), commit);

  await update();
  assert.equal(await tell('the job', 'go on again'), next);
  assert.ok(locked().includes(next));
});
