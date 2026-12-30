import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import type { TestContext } from 'node:test';

import { startRelay } from '../start-relay.ts';
import type { Size } from './browser.ts';
import { startBrowser } from './browser.ts';
import type { MadeUpBox } from './made-up-box.ts';
import { madeUpBox } from './made-up-box.ts';
import { madeUpRepo } from './made-up-repo.ts';
import type { Page } from './page.ts';
import { openPage } from './page.ts';
import { program } from './program.ts';
import { steps } from './steps.ts';

export interface World {
  page: Page;
  box: MadeUpBox;
  // The address of a repo that the box can clone.
  repo: string;
  // Ends fluxd as a person does, starts it again, and loads the page anew.
  restart: () => Promise<void>;
}

// A relay, a box with a repo to clone, and a browser of this size that was let in: all of it for
// this test alone, in folders and on ports of its own.
export const begin = async (t: TestContext, size: Size): Promise<World> => {
  const { address } = await startRelay(t, {});
  const box = await madeUpBox(t, address);
  const { env } = box;
  const home = homedir();
  assert.ok(!Object.values(env).some((value) => value.includes(home)), 'it knows the real home');
  const repo = await madeUpRepo(env, box.folder);
  let fluxd = await program.fluxd(t, env);
  const page = openPage(await startBrowser(t, size));
  await steps.letIn(t, env, page);
  return {
    page,
    box,
    repo,
    restart: async () => {
      fluxd.child.kill('SIGTERM');
      assert.equal(await fluxd.ended, 0);
      await page.shows('Disconnected.');
      fluxd = await program.fluxd(t, env);
      await page.hides('Disconnected.');
      await page.reload();
    },
  };
};
