import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

import type { Browser, Size } from './test/browser.ts';
import { startBrowser } from './test/browser.ts';
import { openPage } from './test/page.ts';

// The dots of the list, which say how each session stands, in the app on the pretend fluxd: that has them all.
// Run by `pnpm run e2e`.

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));

const startDemo = async (t: TestContext): Promise<string> => {
  const outDir = await mkdtemp(join(tmpdir(), 'flux-demo-'));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const shared = { root: app, mode: 'demo', logLevel: 'error' } as const;
  await build({ ...shared, build: { outDir, emptyOutDir: true } });
  const server = await preview({
    ...shared,
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  t.after(() => server.close());
  return server.resolvedUrls?.local[0] ?? '';
};

// Until a box has said how its sessions stand, each row has the dot of one that starts.
const moving = 'Moving to another box';

const ask = async <T>(browser: Browser, expression: string): Promise<T> => {
  const { result } = await browser.ask('Runtime.evaluate', { expression, returnByValue: true });
  return JSON.parse(result?.value ?? 'null') as T;
};

const looks = ['busy', 'hot', 'off', 'ok', 'run'];

// Puts one of each in the same row, one after the other, and says where its words are then.
const places = `JSON.stringify((() => {
  const all = [...document.querySelectorAll('.row .dot')];
  const row = all[0].closest('.row');
  // Only a team that is unfolded has the one that is not filled.
  const one = (look) => all.find((dot) => dot.classList.contains(look))?.cloneNode(true)
    ?? Object.assign(document.createElement('i'), { className: 'dot ' + look });
  return ${JSON.stringify(looks)}.map((look) => {
    row.querySelector('.dot').replaceWith(one(look));
    const title = row.querySelector('b').getBoundingClientRect();
    const line = row.querySelector('.s').getBoundingClientRect();
    return [title.x, title.y, title.width, line.x, line.y, row.offsetHeight].join(' ');
  });
})())`;

const wordsStay = async (browser: Browser, address: string, size: number): Promise<void> => {
  const page = openPage(browser);
  await page.open(address);
  await ask(browser, `localStorage.setItem('flux.text-size', '${String(size)}')`);
  await page.reload();
  await page.shows(moving);
  const found = await ask<string[]>(browser, places);
  assert.equal(found.length, looks.length);
  assert.deepEqual([...new Set(found)], [found[0]], `at ${String(size)} px`);
};

// The parts of what shows that something runs, as they are drawn.
const parts = `JSON.stringify([...document.querySelectorAll('.row .dot.run')].slice(0, 1).flatMap((dot) =>
  [...dot.children].map((one) => {
    const { width, height, backgroundColor } = getComputedStyle(one);
    const moves = one.getAnimations({ subtree: true }).filter(({ playState }) => playState === 'running').length;
    return { size: width + ' ' + height, isSeen: backgroundColor !== 'rgba(0, 0, 0, 0)', moves };
  })))`;
const turning = { size: '13px 13px', isSeen: false, moves: 1 };
const still = { size: '5px 5px', isSeen: true, moves: 0 };

const prefer = async (browser: Browser, motion: string, forced: string): Promise<void> => {
  await browser.ask('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-reduced-motion', value: motion },
      { name: 'forced-colors', value: forced },
    ],
  });
};
// What tells a filled dot from the page where the system has taken the colours away.
const filled = `JSON.stringify([...document.querySelectorAll('.row .dot:is(.hot, .ok, .busy)')].filter((one) =>
  getComputedStyle(one).backgroundColor === getComputedStyle(document.body).backgroundColor).length)`;

const wordsStayAt = async (t: TestContext, address: string, size: Size): Promise<void> => {
  const browser = await startBrowser(t, size);
  // The smallest text, the usual one and the largest.
  await wordsStay(browser, address, 13);
  await wordsStay(browser, address, 15);
  await wordsStay(browser, address, 19);
};

// Puts a copy of the first that runs on an empty spot of its own: in the list, all around it can change too.
const setApart = `void (() => {
  const spot = Object.assign(document.createElement('div'), { id: 'apart' });
  spot.style.cssText = 'position:fixed;inset:0 auto auto 0;z-index:9999;padding:20px;background:var(--bg)';
  spot.append(document.querySelector('.row .dot.run').cloneNode(true));
  document.body.append(spot);
})()`;
const picture = async (browser: Browser): Promise<unknown> => {
  const clip = { x: 0, y: 0, width: 50, height: 50, scale: 1 };
  return (await browser.ask('Page.captureScreenshot', { clip })).data;
};

// Whether this part of it can be seen, whatever its style says: the picture is another without it.
const isDrawn = async (browser: Browser, part = ''): Promise<boolean> => {
  const show = (visibility: string): Promise<unknown> =>
    ask(
      browser,
      `void (document.querySelector('#apart > .dot${part}').style.visibility = '${visibility}')`,
    );
  await show('hidden');
  const without = await picture(browser);
  await show('');
  return (await picture(browser)) !== without;
};

// How far the middles of its two parts are from each other.
const apart = `JSON.stringify((() => {
  const [one, two] = [...document.querySelector('#apart > .dot').children].map((part) => part.getBoundingClientRect());
  return Math.hypot(one.x + one.width / 2 - two.x - two.width / 2, one.y + one.height / 2 - two.y - two.height / 2);
})())`;

// Holds all that moves at this moment of it.
const holdAt = (browser: Browser, ms: number): Promise<unknown> =>
  ask(
    browser,
    `void document.getAnimations().forEach((one) => { one.pause(); one.currentTime = ${String(ms)}; })`,
  );

// Titles of many lengths at a tool that runs, and those where the spinner is not in one line with its word.
const parted = `JSON.stringify((() => {
  const list = Object.assign(document.createElement('ul'), { className: 'steps' });
  list.style.width = '330px';
  const dot = document.querySelector('.row .dot.run').outerHTML;
  list.innerHTML = Array.from({ length: 60 }, (_, at) =>
    '<li>Read <code>' + 'a'.repeat(at + 1) + '</code> <span class="muted">' + dot + 'running</span></li>').join('');
  document.body.append(list);
  const lines = [...list.children].map((line) => {
    const word = document.createRange();
    word.selectNodeContents(line.querySelector('.muted').lastChild);
    const { top, bottom } = word.getBoundingClientRect();
    const spinner = line.querySelector('.dot').getBoundingClientRect();
    return { height: line.offsetHeight, isOne: spinner.top < bottom && spinner.bottom > top };
  });
  list.remove();
  return {
    parted: lines.flatMap(({ isOne }, at) => (isOne ? [] : [at + 1])),
    heights: new Set(lines.map(({ height }) => height)).size,
  };
})())`;

await test('the dots of the list', { timeout: 120_000 }, async (t) => {
  const address = await startDemo(t);
  const same = 'words stay on the same pixel whatever the dot';
  await t.test(`${same}: on a phone`, (one) => wordsStayAt(one, address, 'phone'));
  await t.test(`${same}: in a window`, (one) => wordsStayAt(one, address, 'usual'));
  await t.test('what runs turns, or is two small dots for whoever wants no motion', async (one) => {
    const browser = await startBrowser(one);
    const page = openPage(browser);
    await page.open(address);
    await page.shows(moving);
    await ask(browser, setApart);
    const looksLike = async (motion: string, forced: string, form: object): Promise<void> => {
      await prefer(browser, motion, forced);
      assert.deepEqual(await ask(browser, parts), [form, form], `${motion}, ${forced}`);
      assert.ok(await isDrawn(browser), `nothing is seen with ${motion}, ${forced}`);
    };
    await looksLike('reduce', 'none', still);
    // Two of them, and neither on the other.
    assert.ok((await ask<number>(browser, apart)) >= 5, 'the two still dots are on one spot');
    assert.ok(await isDrawn(browser, ' > i:first-child'), 'the first still dot is not seen');
    assert.ok(await isDrawn(browser, ' > i:last-child'), 'the second still dot is not seen');
    await looksLike('reduce', 'active', still);
    assert.equal(await ask(browser, filled), 0);
    await looksLike('no-preference', 'active', turning);
    await looksLike('no-preference', 'none', turning);
    await holdAt(browser, 0);
    const before = await picture(browser);
    await holdAt(browser, 250);
    assert.notEqual(await picture(browser), before, 'nothing has moved in a quarter of a second');
  });
  await t.test('at a tool that runs, it stays in one line with its word', async (one) => {
    const browser = await startBrowser(one);
    const page = openPage(browser);
    await page.open(address);
    await page.shows(moving);
    const found = await ask<{ parted: number[]; heights: number }>(browser, parted);
    assert.deepEqual(found.parted, []);
    // Some of the lines did have to break.
    assert.ok(found.heights > 1);
  });
});
