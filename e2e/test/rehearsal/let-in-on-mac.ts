import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import { built } from '../../built.ts';
import { startRelay } from '../../start-relay.ts';
import { boxAtRelay } from '../beside/box-at-relay.ts';
import { startBrowser } from '../browser.ts';
import { openPage, type Page } from '../page.ts';
import type { Program } from '../program.ts';
import { steps } from '../steps.ts';
import { givenEnv } from './given-env.ts';

// Starts a relay, and pairs a browser there with the fluxd that runs as the service on this data
// folder. That is given its relay by the setting and by no variable.
export const letInOnMac = async (
  t: TestContext,
  open: (line: string) => Program,
  data: string,
): Promise<Page> => {
  const app = join(dirname(built('relay')), '../../app/dist');
  const { address } = await startRelay(t, { FLUX3_APP_DIR: app });
  const arrived = await boxAtRelay(t, { ...givenEnv(), FLUXD_DATA: data }, address);
  const setting = open(`fluxd relay set ${address}`);
  await setting.until('(yes/no) ');
  setting.type('yes');
  await setting.until('Done.');
  await setting.ended;
  await arrived();
  const page = openPage(await startBrowser(t, 'wide'));
  await steps.letInBy(open('fluxd pair'), page);
  return page;
};
