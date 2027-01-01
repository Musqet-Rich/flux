import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { build } from 'vite';

import { startRelay } from '../start-relay.ts';
import type { Browser, Size } from './browser.ts';
import { startBrowser } from './browser.ts';
import { emptyFolder } from './empty-folder.ts';
import { lookOver } from './look-over.ts';
import type { Page } from './page.ts';
import { openPage } from './page.ts';

const app = fileURLToPath(new URL('../../apps/app/', import.meta.url));

export interface World {
  browser: Browser;
  page: Page;
  // Fails if something is wrong with the screen that is shown.
  look: (name: string) => Promise<void>;
}

export const say = async <T>({ ask }: Browser, expression: string): Promise<T> =>
  (await ask('Runtime.evaluate', { expression, returnByValue: true })).result?.value as T;

// The app on the pretend fluxd, at its list.
export const openDemo = async (
  t: TestContext,
  size: Size,
  plugins: Plugin[] = [],
): Promise<World> => {
  const folder = await emptyFolder(t);
  await build({ root: app, mode: 'demo', logLevel: 'error', plugins, build: { outDir: folder } });
  const { address } = await startRelay(t, { FLUX3_APP_DIR: folder });
  const browser = await startBrowser(t, size);
  const page = openPage(browser);
  await page.open(address);
  return {
    browser,
    page,
    look: async (name) => {
      const wrong = await lookOver(browser, `${size}-${name}`);
      assert.deepEqual([...wrong, ...browser.errors], []);
    },
  };
};

// The same at the screen for a new session.
export const begin = async (t: TestContext, size: Size, plugins: Plugin[] = []): Promise<World> => {
  const world = await openDemo(t, size, plugins);
  const { browser, page } = world;
  await page.press('New');
  await page.write('Message', 'Mend the login page');
  await page.reach('.quiet[aria-label^="Model:"]');
  const seen = `[...document.querySelectorAll('.new-menu')].some((one) => one.checkVisibility())`;
  assert.equal(await say(browser, seen), false, 'a closed menu is not seen');
  const bar = `[document.body, ...document.querySelectorAll('.new-menu')].map((one) => getComputedStyle(one).scrollbarColor)`;
  const bars = new Set(await say<string[]>(browser, bar));
  assert.ok(bars.size === 1 && !bars.has('auto'), 'its scrollbar has the colours of the theme');
  return world;
};

export const narrow = async ({ ask }: Browser, width: number): Promise<void> => {
  await ask('Emulation.setDeviceMetricsOverride', {
    width,
    height: 640,
    mobile: true,
    deviceScaleFactor: 1,
  });
};
// As large as the settings of the app let it be.
export const largest = (browser: Browser): Promise<unknown> =>
  say(browser, `document.documentElement.style.setProperty('--fs', '${String(19 / 16)}rem')`);

// The name of a folder that no phone has room for.
export const long =
  '/work/a-folder-with-a-name-that-is-far-too-long-for-any-phone-and-goes-on-and-on';

const codes = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, ' ': 32 };
const texts: Partial<Record<keyof typeof codes, object>> = {
  Enter: { text: '\r' },
  ' ': { text: ' ' },
};
// `modifiers`: 8 is Shift.
export const key = async (
  { ask }: Browser,
  name: keyof typeof codes,
  modifiers = 0,
): Promise<void> => {
  const pressed = { key: name, code: name, windowsVirtualKeyCode: codes[name], modifiers };
  const text = texts[name] ?? {};
  await ask('Input.dispatchKeyEvent', { type: 'keyDown', ...pressed, ...text });
  await ask('Input.dispatchKeyEvent', { type: 'keyUp', ...pressed });
};
