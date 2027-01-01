import assert from 'node:assert/strict';
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

import { startRelay } from './start-relay.ts';
import type { Browser } from './test/browser.ts';
import { startBrowser } from './test/browser.ts';
import { emptyFolder } from './test/empty-folder.ts';
import type { Page } from './test/page.ts';
import { openPage } from './test/page.ts';

// What is fetched for maths, in the app on the pretend fluxd, served by the built relay with its policy. Run
// by `pnpm run e2e`.

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));

// Which fonts the machine has must not matter, so the style sheet that is served names others. At least one
// of these is on every machine that runs this.
const here =
  'local("Arial"),local("ArialMT"),local("DejaVu Sans"),local("DejaVuSans"),local("Liberation Sans"),local("LiberationSans")';
const nowhere = 'local("No Such Font")';

interface Served {
  browser: Browser;
  page: Page;
  // The files that the page has asked for so far and that are for maths only, and all that is not from the
  // relay.
  asked: () => { temml: number; fonts: number; elsewhere: string[] };
}

const styleSheet = async (folder: string): Promise<string> => {
  const names = await readdir(join(folder, 'assets'));
  const name = names.find((one) => one.endsWith('.css'));
  assert.ok(name !== undefined);
  return join(folder, 'assets', name);
};

const serve = async (t: TestContext, made: string, fonts: string): Promise<Served> => {
  const folder = await emptyFolder(t);
  await cp(made, folder, { recursive: true });
  const sheet = await styleSheet(folder);
  const text = await readFile(sheet, 'utf8');
  const named = /(?:local\([^)]*\),?)+/u;
  assert.match(text, named);
  await writeFile(sheet, text.replace(named, `${fonts},`));
  const { address } = await startRelay(t, { FLUX3_APP_DIR: folder });
  const browser = await startBrowser(t, 'phone');
  const urls: string[] = [];
  browser.follow('Network.requestWillBeSent', ({ request }) => {
    urls.push(request?.url ?? '');
  });
  await browser.ask('Network.enable');
  const page = openPage(browser);
  await page.open(address);
  return {
    browser,
    page,
    asked: () => ({
      temml: urls.filter((url) => url.includes('/assets/make-maths-')).length,
      fonts: urls.filter((url) => /\.(?:woff2?|ttf|otf)(?:\?|$)/u.test(url)).length,
      elsewhere: urls.filter((url) => !url.startsWith(address) && !/^(?:data|blob):/u.test(url)),
    }),
  };
};

const ask = async <T>({ ask: say }: Browser, expression: string): Promise<T> => {
  const { result } = await say('Runtime.evaluate', {
    expression: `Promise.resolve(${expression}).then(JSON.stringify)`,
    awaitPromise: true,
    returnByValue: true,
  });
  return JSON.parse(result?.value ?? 'null') as T;
};

const begin = async ({ page }: Served, text: string): Promise<void> => {
  await page.press('New');
  await page.write('Message', text);
  await page.press('Start');
};

const sum =
  String.raw`The sum $x^2$ is` +
  '\n\n' +
  String.raw`$$\left(\begin{matrix}a\\b\\c\end{matrix}\right)$$`;
// A formula has to be drawn before a font is asked for, and that takes a frame or two.
const fontsAreIn = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  .then(() => document.fonts.ready).then(() => document.querySelectorAll('math').length)`;
const drawMaths = async (served: Served): Promise<void> => {
  await begin(served, sum);
  await served.page.reach('.formula math');
  assert.equal(await ask(served.browser, fontsAreIn), 2);
};

const withoutFont = async (one: TestContext, made: string): Promise<void> => {
  const bare = await emptyFolder(one);
  await cp(made, bare, { recursive: true });
  const fonts = (await readdir(join(bare, 'assets'))).filter((name) => name.endsWith('.woff2'));
  assert.equal(fonts.length, 1);
  await rm(join(bare, 'assets', fonts[0] ?? ''));
  const served = await serve(one, bare, nowhere);
  await drawMaths(served);
  assert.deepEqual(served.asked(), { temml: 1, fonts: 1, elsewhere: [] });
  // Three letters below each other, each as wide as one is, with no room beside them.
  const cells = `[...document.querySelectorAll('.formula mtd')].map((cell) => {
    const { width, height } = cell.getBoundingClientRect();
    return { text: cell.textContent, isSeen: width > 5 && height > 10 };
  })`;
  const seen = ['a', 'b', 'c'].map((text) => ({ text, isSeen: true }));
  assert.deepEqual(await ask(served.browser, cells), seen);
};

// From now on the first request for each of these files fails, as when the line is down for a moment.
const refuseOnce = async ({ browser }: Served): Promise<void> => {
  const refused = new Set<string>();
  browser.follow('Fetch.requestPaused', ({ requestId, request }) => {
    const file = (request?.url ?? '').replace(/\?.*$/u, '');
    const isNew = !refused.has(file);
    refused.add(file);
    void (isNew
      ? browser.ask('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' })
      : browser.ask('Fetch.continueRequest', { requestId }));
  });
  const patterns = ['*/make-maths-*', '*.woff2*'].map((urlPattern) => ({ urlPattern }));
  await browser.ask('Fetch.enable', { patterns });
};
const isLoaded = `new Promise((done) => {
  const look = () => {
    if ([...document.fonts].some(({ status }) => status === 'loaded')) done(true);
    else requestAnimationFrame(look);
  };
  look();
})`;
const ours = `[...document.fonts].map(({ status }) => status)`;

const askedAgain = async (one: TestContext, made: string): Promise<void> => {
  const served = await serve(one, made, nowhere);
  const { browser, page } = served;
  const say = async (text: string): Promise<void> => {
    await page.write('Message', text);
    await page.press('Send');
  };
  await refuseOnce(served);
  const failed = browser.hears('Network.loadingFailed', () => true);
  await begin(served, 'First $x^2$');
  await failed;
  // As it was written.
  await page.shows('First $x^2$');
  assert.equal(served.asked().temml, 1);
  await say('Second\n\n$$\ny^2\n$$');
  await page.reach('.formula math');
  // The first one is drawn now too.
  await ask(browser, fontsAreIn);
  const first = `[...document.querySelectorAll('p:has(math)')].some((one) => one.textContent === 'First x2')`;
  assert.equal(await ask(browser, first), true);
  assert.deepEqual(served.asked(), { temml: 2, fonts: 1, elsewhere: [] });
  assert.deepEqual(await ask(browser, ours), ['error']);
  await say('Third\n\n$$\n\\sqrt{z}\n$$');
  await page.reach('.formula msqrt');
  await ask(browser, isLoaded);
  assert.deepEqual(served.asked(), { temml: 2, fonts: 2, elsewhere: [] });
  assert.deepEqual(await ask(browser, ours), ['error', 'loaded']);
};

// Words break in a cell, and a formula cannot.
const inItsCell = async (one: TestContext, made: string): Promise<void> => {
  const served = await serve(one, made, here);
  const long = Array.from('abcdefghijklmnopqrstuvwx').join('+');
  await begin(served, `| a | b |\n|---|---|\n| $${long}$ | NEXT CELL |`);
  await served.page.reach('td math');
  const facts = `(() => {
    const maths = document.querySelector('td math');
    const isIn = maths.getBoundingClientRect().right <= maths.closest('td').getBoundingClientRect().right;
    const table = maths.closest('.wide');
    return { isIn, scrolls: table.scrollWidth > table.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
  })()`;
  assert.deepEqual(await ask(served.browser, facts), { isIn: true, scrolls: true, page: 0 });
};

await test('what is fetched for maths', { timeout: 180_000 }, async (t) => {
  const made = await emptyFolder(t);
  await build({ root: app, mode: 'demo', logLevel: 'error', build: { outDir: made } });

  await t.test('nothing in a chat without maths', async (one) => {
    const served = await serve(one, made, nowhere);
    await begin(served, 'It costs $5 and $10, and `$x$` is code');
    await served.page.shows('It costs $5 and $10');
    await ask(served.browser, fontsAreIn);
    assert.deepEqual(served.asked(), { temml: 0, fonts: 0, elsewhere: [] });
  });

  await t.test('no font if the device has one', async (one) => {
    const served = await serve(one, made, here);
    await drawMaths(served);
    assert.deepEqual(served.asked(), { temml: 1, fonts: 0, elsewhere: [] });
  });

  await t.test('our font, once, if it has none', async (one) => {
    const served = await serve(one, made, nowhere);
    await drawMaths(served);
    assert.deepEqual(served.asked(), { temml: 1, fonts: 1, elsewhere: [] });
    const loaded = `[...document.fonts].map(({ family, status }) => family.replaceAll('"', '') + ' ' + status)`;
    assert.deepEqual(await ask(served.browser, loaded), ['Flux Maths loaded']);
    assert.deepEqual(served.browser.errors, []);
  });

  await t.test('and without it the formula is still there', (one) => withoutFont(one, made));

  await t.test('what could not be had is asked for again', (one) => askedAgain(one, made));

  await t.test('a wide formula in a table is not over the next cell', (one) =>
    inItsCell(one, made),
  );

  await t.test('a wide formula scrolls in its own line, and the page does not', async (one) => {
    const served = await serve(one, made, here);
    const long = Array.from({ length: 40 }, (_, at) => `x_{${String(at)}}`).join('+');
    await begin(served, `In a line $${long}$ here\n\n$$${long}$$\n\n| a |\n|---|\n| $${long}$ |`);
    await served.page.reach('.formula math');
    // Not `.col`: each row is a little wider than that, for its buttons.
    const widths = `(() => {
      const isWide = (one) => one.scrollWidth > one.clientWidth;
      const all = [...document.querySelectorAll('.formula, .words:has(math), .wide')];
      const outer = [...document.querySelectorAll('.msgs, .item, .me')];
      return { scroll: all.filter(isWide).length, page: document.documentElement.scrollWidth - innerWidth, wide: outer.filter(isWide).length };
    })()`;
    assert.deepEqual(await ask(served.browser, widths), { scroll: 3, page: 0, wide: 0 });
  });
});
