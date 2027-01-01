import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import type { Both } from './test/beside/both.ts';
import { both } from './test/beside/both.ts';
import { deleteForGood } from './test/beside/delete-for-good.ts';
import { startBrowser } from './test/browser.ts';
import type { Page } from './test/page.ts';
import { openPage } from './test/page.ts';
import { steps } from './test/steps.ts';

// V2 as people have it and the built V3 run on one machine, for one person, in one repo. Whatever one
// of them does, everything of the other is the same before and after it. How that is compared, and that
// the comparison sees a fault, is in `beside-faults.test.ts`. Both have pretend agents, and a home and
// relays of their own that are gone after the test. Run by `pnpm run e2e:path`, which builds first.

const { startInRepo, letIn } = steps;

const runInTerminal = async (page: Page): Promise<void> => {
  await page.press('Terminal');
  await page.write('Command', 'echo begun; sleep 1000');
  await page.press('Run');
  await page.texts('.term pre', 1);
};

const removeWorktree = async (page: Page): Promise<void> => {
  await page.press('Session');
  await page.press('Remove worktree…');
  await page.decide('Remove');
  await page.shows('The worktree was removed.');
};

const v3Lives = async (t: TestContext, v3: Both['v3']): Promise<void> => {
  const { page, repo } = v3;
  await letIn(t, v3.box.env, openPage(await startBrowser(t)));
  await page.decide('Keep');
  await page.hides('New member');
  await startInRepo(page, repo, 'the first job');
  await startInRepo(page, repo, 'the second job');
  await removeWorktree(page);
  // git forgets the removed one before it makes the next one, and may not have done so earlier.
  await startInRepo(page, repo, 'the third job');
  await v3.restart();
  await page.press('the first job');
  // The next fluxd ends it, and nothing that V2 has left running.
  await runInTerminal(page);
  await v3.crash();
  await page.press('the first job');
  // It was answered, and what is asked is there as soon as the list is.
  await page.hides('New member');
};

const forGood = { removeWorktree: true, deleteBranch: true, discard: true };

// Both want one branch, and V2 then wants one that V3 has.
const wantTheSame = async ({ v3, work, v2, v2Does, v3Does, branches }: Both): Promise<void> => {
  const { page, repo } = v3;
  const { session } = await work('v2/topic');
  const found = await v3Does(async () => {
    await page.press('New');
    await page.write('Message', 'the topic');
    await page.pick('Repo:', 'A repo by its address');
    await page.write('Address of the repo', repo);
    await page.write('Branch, if it matters', 'v2/topic');
    await page.shut('Repo:');
    await page.press('Start');
    await page.shows('re: the topic');
  });
  // V2 keeps it, and V3 took a name of its own beside it.
  const own = branches().find((one) => one.startsWith('v2/topic-')) ?? '';
  assert.deepEqual(found, [
    `new: branch refs/heads/${own}`,
    `new: file home/repos/web/.git/logs/refs/heads/${own}`,
    `new: file home/repos/web/.git/refs/heads/${own}`,
  ]);

  const ofV3 = branches('checked out').find((one) => one.startsWith('flux-')) ?? '';
  const isRefused = (): Promise<void> => assert.rejects(work(ofV3), /already (?:used|exists)/u);
  assert.deepEqual(await v2Does(isRefused), []);
  // It takes its own away for good, and nothing that only begins like it.
  const archive = (): Promise<unknown> =>
    v2()
      .device()
      .ask('sessions.archive', { session, ...forGood });
  assert.deepEqual(await v2Does(archive), []);
  assert.equal(branches().includes('v2/topic'), false);
  assert.ok(branches().includes(own));
};

await test('neither touches what is the other ones', { timeout: 120_000 }, async (t) => {
  const world = await both(t);
  const { v3, work, v2, v2Does, v3Does, branches } = world;
  const { page } = v3;

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('V2 is started for the first time, and paired');
  assert.deepEqual(await v2Does(world.startV2), []);
  const one = await work('v2/one');
  await work('v2/two');

  t.diagnostic('V3 lets a second app in, works, removes a worktree, and is ended and killed');
  assert.deepEqual(await v3Does(() => v3Lives(t, v3)), []);
  await runInTerminal(page);

  t.diagnostic('V2 works, is ended and killed, and clears up after a folder deleted by hand');
  const v2Lives = async (): Promise<void> => {
    const three = await work('v2/three');
    await v2().restart('SIGTERM');
    await v2().restart('SIGKILL');
    const { ask } = v2().device();
    await ask('sessions.archive', { session: three.session, ...forGood });
    // A folder that was deleted by hand is cleared up too.
    await rm(one.worktree, { recursive: true });
    await ask('sessions.archive', { session: one.session, ...forGood });
  };
  assert.deepEqual(await v2Does(v2Lives), []);
  assert.equal(branches().includes('v2/one'), false);

  t.diagnostic('both want one branch');
  await wantTheSame(world);

  t.diagnostic('each is stopped while the other runs, and V3 has erased a session before that');
  assert.deepEqual(await v2Does(() => v2().stop()), []);
  await v2().start();
  const v3Ends = async (): Promise<void> => {
    await deleteForGood(v3, 'the third job');
    await v3.stop();
  };
  assert.deepEqual(await v3Does(v3Ends), []);
});
