import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startBrowser } from './test/browser.ts';
import { lookOver } from './test/look-over.ts';
import { openPage } from './test/page.ts';

// Whether the look at a page finds what Tab does not come to, and nothing else, also while the page is still
// being drawn. Run by `pnpm run e2e`.

const pageOf = (body: string, script = ''): string =>
  `data:text/html,${encodeURIComponent(`<!doctype html><title>Page</title><body>${body}<script>${script}</script>`)}`;
const buttons = (name: string, count: number): string =>
  Array.from({ length: count }, (_, at) => `<button>${name} ${String(at)}</button>`).join('');

await test('what comes while Tab goes through the page is gone through too', async (t) => {
  const browser = await startBrowser(t);
  // Far more than one would pass over, in front of what was there and before what was reached.
  const grows = `let tabs = 0;
    addEventListener('keydown', () => {
      tabs += 1;
      if (tabs !== 2) return;
      document.querySelector('nav').innerHTML = '${buttons('Row', 20)}';
      document.querySelector('header').innerHTML = '${buttons('Top', 20)}';
    });`;
  const body = `<header></header>${buttons('First', 3)}<nav></nav>${buttons('Last', 3)}`;
  await openPage(browser).open(pageOf(body, grows));
  assert.deepEqual(await lookOver(browser, 'grows'), []);
  const { result } = await browser.ask('Runtime.evaluate', {
    expression: `String([...document.querySelectorAll('button')].filter((one) => window.reached.has(one)).length)`,
  });
  assert.equal(result?.value, '46');
});

await test('what Tab never comes to is named, also if it came late', async (t) => {
  const browser = await startBrowser(t);
  const traps = `addEventListener('keydown', (event) => {
      if (document.activeElement.innerText !== 'First 2') return;
      event.preventDefault();
      document.querySelector('nav').innerHTML = '${buttons('Late', 1)}';
      document.querySelector('button').focus();
    });`;
  const body = `${buttons('First', 3)}${buttons('Last', 1)}<nav></nav>`;
  await openPage(browser).open(pageOf(body, traps));
  assert.deepEqual(await lookOver(browser, 'traps'), [
    'traps, not reached with Tab: Last 0',
    'traps, not reached with Tab: Late 0',
  ]);
});

await test('what comes behind Tab is gone through in the next round', async (t) => {
  const browser = await startBrowser(t);
  // More old ones stand before it than a round has steps to spare.
  const late = `let tabs = 0;
    addEventListener('keydown', () => {
      tabs += 1;
      if (tabs === 11) document.querySelector('nav').innerHTML = '${buttons('Late', 1)}';
    });`;
  await openPage(browser).open(
    pageOf(`${buttons('First', 9)}<nav></nav>${buttons('Last', 3)}`, late),
  );
  assert.deepEqual(await lookOver(browser, 'late'), []);
});

await test('a page that brings something new at each Tab is named, and the walk ends', async (t) => {
  const browser = await startBrowser(t);
  const endless = `let tabs = 0;
    addEventListener('keydown', () => {
      const one = document.createElement('button');
      one.innerText = 'New ' + tabs;
      document.body.append(one);
      tabs += 1;
    });`;
  await openPage(browser).open(pageOf(buttons('First', 3), endless));
  assert.deepEqual(await lookOver(browser, 'endless'), [
    'endless, Tab comes to something new for ever',
    'endless, not reached with Tab: New 998',
    'endless, not reached with Tab: New 999',
    'endless, not reached with Tab: New 1000',
  ]);
});

// A text in a box, and a button beside it.
const box = `${buttons('First', 1)}<div class="box"><div><textarea aria-label="Text"></textarea></div><div>${buttons('In', 1)}</div></div>${buttons('Last', 1)}`;
const unseen = async (what: string, style: string, found: string[]): Promise<void> => {
  await test(`whether the keyboard is seen: ${what}`, async (t) => {
    const browser = await startBrowser(t);
    await openPage(browser).open(pageOf(`<style>${style}</style>${box}`));
    const all = found.map((name) => `box, focus is not seen: ${name}`);
    assert.deepEqual(await lookOver(browser, 'box'), all);
  });
};
const bare = 'textarea:focus { outline: none; }';
await unseen(
  'by the border of its box, and then for that control only',
  '.box { border: 1px solid #ccc; } .box:has(textarea:focus) { border-color: #700; } .box :focus { outline: none; }',
  ['In 0'],
);
await unseen(
  'not by a border that is hardly another',
  `.box { border: 1px solid #ccc; } .box:has(textarea:focus) { border-color: #cdcdcd; } ${bare}`,
  ['Text'],
);
await unseen(
  'not by the colour of a border that is not there',
  `.box { color: #ccc; } .box:has(textarea:focus) { color: #700; } ${bare}`,
  ['Text'],
);
await unseen(
  'not by one without a width',
  `.box { border: 0 solid #ccc; } .box:has(textarea:focus) { border-color: #700; } ${bare}`,
  ['Text'],
);
await unseen(
  'not by a ring on its own colour',
  '.box button { background: #700; } .box button:focus { outline: 2px solid #700; outline-offset: -2px; }',
  ['In 0'],
);
await unseen(
  'by the same ring if it stands outside',
  '.box button { background: #700; } .box button:focus { outline: 2px solid #700; outline-offset: 2px; }',
  [],
);
const icon = (name: string, style: string, height = 100): string =>
  `<button aria-label="${name}"><svg class="icon icon-${name}" viewBox="0 0 256 256" width="21" height="21" style="${style}"><path d="M0,0H256V${String(height)}H0Z"/></svg></button>`;
await test('an icon that is hard to see is named, whatever makes it so', async (t) => {
  const browser = await startBrowser(t);
  const body = [
    '<style>button { background: rgb(255, 255, 255); }</style>',
    icon('good', 'fill: rgb(90, 90, 90)'),
    icon('pale', 'fill: rgb(200, 200, 200)'),
    icon('dim', 'fill: rgb(0, 0, 0); opacity: 0.2'),
    `<div style="opacity: 0.2">${icon('inside', 'fill: rgb(0, 0, 0)')}</div>`,
    icon('clear', 'fill: transparent'),
    icon('empty', 'fill: none'),
    icon('dots', 'fill: rgb(0, 0, 0)', 20),
  ].join('');
  await openPage(browser).open(pageOf(body));
  const wrong = [
    'faint, 1.7 to 1: icon-pale on pale',
    'faint, 1.6 to 1: icon-dim on dim',
    'faint, 1.6 to 1: icon-inside on inside',
    'not one whole colour, rgba(0, 0, 0, 0): icon-clear on clear',
    'not one whole colour, none: icon-empty on empty',
    'points of 1.6 pixels: icon-dots on dots',
  ].map((one) => `icons, light: ${one}`);
  const found = await lookOver(browser, 'icons');
  assert.deepEqual(
    found.filter((one) => one.startsWith('icons, light')),
    wrong,
  );
});

const breaks = async (when: string, script: string): Promise<void> => {
  await test(`a page that breaks the look ${when} is named, and the walk ends there`, async (t) => {
    const browser = await startBrowser(t);
    await openPage(browser).open(pageOf(buttons('First', 3), script));
    assert.deepEqual(await lookOver(browser, 'breaks'), ['breaks, it could not be looked at']);
  });
};
await breaks(
  'at once',
  `Object.defineProperty(window, 'reached', { set: () => { throw new Error('broken'); } });`,
);
await breaks(
  'on the way',
  `addEventListener('keydown', () => { document.querySelector = undefined; });`,
);

await test('the keyboard is seen also where Tab left the page just before', async (t) => {
  const browser = await startBrowser(t);
  const ring = '<style>:focus-visible { outline: 2px solid #700; }</style>';
  // It begins at the last one, so the first Tab leaves the page.
  const last = `document.querySelectorAll('button')[1].focus();`;
  await openPage(browser).open(pageOf(`${ring}${buttons('Only', 2)}`, last));
  // A second Tab follows each one before the browser is done with the first, as on a slow machine. Of the two
  // controls and the place outside the page, it still comes to each.
  const held: (object | undefined)[] = [];
  const ask: typeof browser.ask = async (method, params) => {
    if (method !== 'Input.dispatchKeyEvent') return browser.ask(method, params);
    held.push(params);
    if (held.length < 2) return {};
    const press = held.splice(0);
    await Promise.all([...press, ...press].map((each) => browser.ask(method, each)));
    return {};
  };
  assert.deepEqual(await lookOver({ ...browser, ask }, 'leaves'), []);
});
