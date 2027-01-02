import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { TestContext } from 'node:test';

import { startRelay } from '../start-relay.ts';
import { startBrowser } from './browser.ts';
import { madeUpBox } from './made-up-box.ts';
import { madeUpRepo } from './made-up-repo.ts';
import { openPage, type Page } from './page.ts';
import { runningVersion } from './running-version.ts';
import { steps } from './steps.ts';

export interface UpdatedBox {
  readonly page: Page;
  // Ends fluxd, and starts the later version in its place.
  readonly update: () => Promise<void>;
  // Types `fluxd update --back`, and does the same with the version before.
  readonly goBack: () => Promise<void>;
  // Starts a session in the repo. Gives the folder that its agent works in.
  readonly start: (job: string) => Promise<string>;
  // Opens this session, tells it this and waits for the answer. Gives the folder that it was read in.
  readonly tell: (job: string, text: string) => Promise<string>;
  readonly git: (folder: string, ...args: readonly string[]) => string;
  // The folders of the worktrees that git has as locked, in order.
  readonly locked: () => string[];
}

// A box that runs the version before (`two-versions.ts`) and has a repo to clone, and a browser with the app of
// this checkout that was let in.
export const updatedBox = async (t: TestContext): Promise<UpdatedBox> => {
  const { address } = await startRelay(t, {});
  const box = await madeUpBox(t, address);
  const { env, folder } = box;
  const repo = await madeUpRepo(env, folder);
  const versions = await runningVersion(t, box);
  const page = openPage(await startBrowser(t, 'wide'));
  await steps.letInBy(versions.typed('pair'), page);

  const shownBy = async (goOn: () => Promise<void>): Promise<void> => {
    await goOn();
    await page.hides('Disconnected.');
  };
  const git: UpdatedBox['git'] = (at, ...args) =>
    execFileSync('git', ['-C', at, ...args], { env, encoding: 'utf8' });
  const readIn = async (text: string): Promise<string> => {
    const one = (await box.read()).findLast((read) => read.text === text);
    assert.ok(one, `no agent has read "${text}"`);
    return one.folder;
  };
  return {
    page,
    git,
    update: () => shownBy(versions.update),
    goBack: () => shownBy(versions.goBack),
    start: async (job) => {
      await steps.startInRepo(page, repo, job);
      return readIn(job);
    },
    tell: async (job, text) => {
      await page.press(job);
      await steps.send(page, text);
      await steps.answers(page, `re: ${text}`);
      return readIn(text);
    },
    locked: () =>
      git(`${env['HOME'] ?? ''}/web`, 'worktree', 'list', '--porcelain')
        .split('\n\n')
        .filter((one) => /^locked\b/mu.test(one))
        .map((one) => /^worktree (.*)$/mu.exec(one)?.[1] ?? '')
        .toSorted(),
  };
};
