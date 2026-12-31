import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { startRelay } from '../start-relay.ts';
import type { Size } from './browser.ts';
import { startBrowser } from './browser.ts';
import type { MadeUpBox } from './made-up-box.ts';
import { lookOver } from './look-over.ts';
import { madeUpBox } from './made-up-box.ts';
import { madeUpRepo } from './made-up-repo.ts';
import type { Page } from './page.ts';
import { openPage } from './page.ts';
import { program } from './program.ts';
import { steps } from './steps.ts';

export interface World {
  page: Page;
  box: MadeUpBox;
  // Of its relay.
  address: string;
  // The address of a repo that the box can clone.
  repo: string;
  // Ends fluxd as a person does, starts it again, and loads the page anew.
  restart: () => Promise<void>;
  // Closes the page, kills fluxd in the middle of whatever it does, starts it again, and only then opens
  // the page.
  crash: () => Promise<void>;
  // The number of the fluxd that runs.
  fluxd: () => number;
  // Ends fluxd as a person does.
  stop: () => Promise<void>;
  // Fails if something is wrong with the screen that is shown, or was in the console until now. The name
  // is for its pictures.
  look: (name: string) => Promise<void>;
}

// A relay, a box with a repo to clone, and a browser of this size that was let in: all of it for
// this test alone, in folders and on ports of its own. fluxd gets `more` in its environment.
export const begin = async (
  t: TestContext,
  size: Size,
  more: Readonly<Record<string, string>> = {},
): Promise<World> => {
  const { address } = await startRelay(t, {});
  const box = await madeUpBox(t, address);
  const { env } = box;
  Object.assign(env, more);
  const repo = await madeUpRepo(env, box.folder);
  let fluxd = await program.fluxd(t, env);
  const browser = await startBrowser(t, size);
  const page = openPage(browser);
  await steps.letIn(t, env, page);
  const stop = async (): Promise<void> => {
    fluxd.child.kill('SIGTERM');
    assert.equal(await fluxd.ended, 0);
    await page.shows('Disconnected.');
  };
  return {
    fluxd: () => fluxd.pid,
    stop,
    address,
    page,
    box,
    repo,
    look: async (name) => {
      assert.deepEqual([...(await lookOver(browser, `${size}-${name}`)), ...browser.errors], []);
    },
    crash: async () => {
      await page.open('about:blank');
      fluxd.child.kill('SIGKILL');
      await fluxd.ended;
      fluxd = await program.fluxd(t, env);
      await page.open(address);
    },
    restart: async () => {
      await stop();
      fluxd = await program.fluxd(t, env);
      await page.hides('Disconnected.');
      await page.reload();
    },
  };
};
