import type { TestContext } from 'node:test';

import { startRelay } from '../../start-relay.ts';
import { startBrowser } from '../browser.ts';
import type { Page } from '../page.ts';
import { openPage } from '../page.ts';
import { program } from '../program.ts';
import { steps } from '../steps.ts';
import { boxAtRelay } from './box-at-relay.ts';

type Env = Record<string, string>;

// The service of fluxd knows no variable for a relay, so a person names one at a terminal.
const setRelay = async (t: TestContext, env: Env, address: string): Promise<void> => {
  const terminal = program.typed(t, env, `relay set ${address}`);
  await terminal.until(`Set it to ${address}?`);
  terminal.type('yes');
  await terminal.until('Done.');
  await terminal.ended;
};

// A relay for the fluxd that runs with this data folder, and its app in a browser, which was let in.
export const appOfV3 = async (
  t: TestContext,
  env: Env,
): Promise<{ page: Page; address: string }> => {
  const { address } = await startRelay(t, {});
  const arrived = await boxAtRelay(t, env, address);
  await setRelay(t, env, address);
  await arrived();
  const page = openPage(await startBrowser(t, 'wide'));
  await steps.letIn(t, env, page);
  return { page, address };
};
