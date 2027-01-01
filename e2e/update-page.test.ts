import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

import { startRelay } from './start-relay.ts';
import type { Browser, Size } from './test/browser.ts';
import { startBrowser } from './test/browser.ts';
import { emptyFolder } from './test/empty-folder.ts';
import { lookOver } from './test/look-over.ts';
import type { Page } from './test/page.ts';
import { openPage } from './test/page.ts';

// How a box is updated from the app, and the app itself is loaded anew, in a real browser, on the pretend
// fluxd. How a real one is updated is in the tests of fluxd. Run by `pnpm run e2e`, which builds the relay.

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));

interface World {
  browser: Browser;
  page: Page;
  address: string;
  look: (name: string) => Promise<void>;
}

// The demo, served by the relay as it serves the app of a release.
const begin = async (t: TestContext, size: Size): Promise<World> => {
  const folder = await emptyFolder(t);
  await build({ root: app, mode: 'demo', logLevel: 'error', build: { outDir: folder } });
  const { address } = await startRelay(t, { FLUX3_APP_DIR: folder });
  const browser = await startBrowser(t, size);
  return {
    browser,
    page: openPage(browser),
    address,
    look: async (name) => {
      const wrong = await lookOver(browser, `${size}-update-${name}`);
      assert.deepEqual([...wrong, ...browser.errors], []);
    },
  };
};

const saidBy = async ({ ask }: Browser, expression: string): Promise<unknown> =>
  (await ask('Runtime.evaluate', { expression, returnByValue: true })).result?.value;

const status = '.box-update output';

const updates = (size: Size): Promise<void> =>
  test(`a box is updated from the app: ${size}`, { timeout: 120_000 }, async (t) => {
    const { page, address, look } = await begin(t, size);
    await page.open(address);
    await page.press('Settings');
    await page.press('Boxes');
    // Its line there, and not the menu for a new session behind it.
    await page.press('Harbour Awake');

    t.diagnostic('it looks by itself');
    await page.sees(status, 'Version 3.0.1 is there.');
    await look('offered');

    t.diagnostic('it waits for what runs, until somebody says otherwise');
    await page.press('Update to 3.0.1');
    await page.sees(status, 'It waits for what runs');
    await page.reach('.waits-for button');
    await look('waits');
    await page.press('Update now, without waiting');
    await page.sees(status, 'Version 3.0.1 is in force');
    await page.sees('.box-row', 'Flux 3.0.1');
    await look('done');
  });

const loads = (size: Size): Promise<void> =>
  test(`a newer app is loaded at a press: ${size}`, { timeout: 120_000 }, async (t) => {
    const { browser, page, address, look } = await begin(t, size);
    // As if a newer relay had been put in the place of this one.
    const newer = createServer((asked, answer) => {
      void (async () => {
        if (asked.url === '/healthz') {
          answer.end(JSON.stringify({ ok: true, version: '9.0.0-rc.1' }));
          return;
        }
        const got = await fetch(new URL(asked.url ?? '/', address));
        const type = got.headers.get('content-type') ?? '';
        answer.writeHead(got.status, { 'content-type': type });
        answer.end(Buffer.from(await got.arrayBuffer()));
      })();
    });
    await new Promise<void>((resolve) => {
      newer.listen(0, '127.0.0.1', resolve);
    });
    t.after(() => {
      newer.closeAllConnections();
      newer.close();
    });
    const place = newer.address();
    assert.ok(typeof place === 'object' && place !== null);
    await page.open(`http://127.0.0.1:${String(place.port)}/`);
    await page.sees('.newer-app', '9.0.0-rc.1');
    // The relay and the box answer in any order. It is looked at once both have.
    await page.texts('.row', 1);
    await look('newer-app');
    await page.press('New');
    await page.write('Message', 'Half a thought');
    await saidBy(browser, 'window.isOld = true');
    // Else it says nothing of a page that is loaded.
    await browser.ask('Page.enable');
    const loaded = browser.hears('Page.loadEventFired', () => true);
    t.diagnostic('it is loaded anew');
    await page.press('Reload');
    await loaded;
    t.diagnostic('what was written is there');
    await page.sees('.newer-app', '9.0.0-rc.1');
    // It is at the same place again.
    await page.reach('.fresh textarea');
    assert.equal(await saidBy(browser, 'window.isOld'), undefined);
    const field = `document.querySelector('.fresh textarea').value`;
    assert.equal(await saidBy(browser, field), 'Half a thought');
    await page.press('Later');
    await page.lacks('.newer-app');
  });

await updates('usual');
await updates('phone');
await loads('usual');
await loads('phone');
