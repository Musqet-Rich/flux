import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextVersion, serviceToUpdate } from '../apps/fluxd/test/service-to-update.ts';
import { startRelay } from './start-relay.ts';
import { startBrowser } from './test/browser.ts';
import { lookOver } from './test/look-over.ts';
import { openPage } from './test/page.ts';
import { program } from './test/program.ts';
import { steps } from './test/steps.ts';

// A person sees that an agent at work was warned of an update. The fluxd is built from the same sources, but
// without launchctl, and something else than launchd starts it again.

const row = 'Flux: an update is coming';

await test('the chat shows once that an update is coming', { timeout: 120_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  const { env, starter, start, letGo, read, inForce } = await serviceToUpdate(address, (end) => {
    t.after(end);
  });
  const service = await start();
  const browser = await startBrowser(t, 'wide');
  const page = openPage(browser);
  const typed = (command: string): ReturnType<typeof program.line> =>
    program.line(t, env, `'${starter}' ${command}`);

  await steps.letInBy(typed('pair'), page);
  await page.press('New');
  await page.write('Message', 'build it');
  await page.press('Start');
  await page.shows('Latest tools of this turn');

  t.diagnostic('the update waits, and the agent is warned');
  const update = typed('update');
  await page.shows(row);
  await page.press(row);
  await page.shows('Flux on this computer is about to be updated.');
  assert.deepEqual(read(), ['build it']);
  assert.deepEqual([...(await lookOver(browser, 'wide-update-warning')), ...browser.errors], []);

  t.diagnostic('it reads that in its turn, and the update goes on');
  letGo();
  await steps.answers(page, 'read in it: This is from Flux, and needs no answer.');
  const { status, said } = await program.result(update);
  assert.equal(status, 0, said);
  assert.ok(inForce().startsWith(`current ${nextVersion} `));
  await service.until('data folder', 2);
  await page.hides('Disconnected.');
  await steps.send(page, 'and now');
  await steps.answers(page, 're: and now');
  assert.equal((await page.texts('.act > button', 1)).filter((one) => one.includes(row)).length, 1);
  assert.equal(read().length, 3);
  assert.deepEqual(service.ends, [0]);
});
