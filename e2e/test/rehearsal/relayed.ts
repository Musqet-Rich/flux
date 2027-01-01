import type { TestContext } from 'node:test';

import { startBrowser } from '../browser.ts';
import { type MadeUpBox, madeUpBox } from '../made-up-box.ts';
import { openPage, type Page } from '../page.ts';
import { program } from '../program.ts';
import { steps } from '../steps.ts';
import type { Certificate } from './certificate.ts';

// A box and an app that are at this address, and a session in which the agent has answered "begin".
export const inSession = async (
  t: TestContext,
  address: string,
  { certificate, hash }: Certificate,
): Promise<{ box: MadeUpBox; page: Page }> => {
  const box = await madeUpBox(t, address);
  const env = { ...box.env, NODE_EXTRA_CA_CERTS: certificate };
  await program.fluxd(t, env);
  const page = openPage(await startBrowser(t, 'usual', hash));
  await steps.letIn(t, env, page);
  await page.press('New');
  // Until Claude Code was looked at, the box has only Pi to offer, and the session would start with that.
  await page.shows('claude-made-up-1');
  await page.write('Message', 'begin');
  await page.press('Start');
  await page.shows('re: begin');
  return { box, page };
};
