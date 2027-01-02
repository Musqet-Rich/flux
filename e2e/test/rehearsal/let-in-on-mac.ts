import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import { built } from '../../built.ts';
import { startRelay } from '../../start-relay.ts';
import { startBrowser } from '../browser.ts';
import { openPage, type Page } from '../page.ts';
import type { Program } from '../program.ts';
import { steps } from '../steps.ts';

// Starts a relay, and pairs a browser there with the fluxd that runs as the service. That is given its
// relay by the setting and by no variable.
export const letInOnMac = async (
  t: TestContext,
  open: (line: string) => Program,
): Promise<Page> => {
  const app = join(dirname(built('relay')), '../../app/dist');
  const { address } = await startRelay(t, { FLUX3_APP_DIR: app });
  const setting = open(`fluxd relay set ${address}`);
  await setting.until('(yes/no) ');
  setting.type('yes');
  await setting.until('Done.');
  await setting.ended;
  const page = openPage(await startBrowser(t, 'wide'));
  await steps.letInBy(open('fluxd pair'), page);
  return page;
};
