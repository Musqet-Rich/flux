import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Browser } from './test/browser.ts';
import type { Page } from './test/page.ts';
import type { World } from './test/new-world.ts';
import { key, openDemo, say } from './test/new-world.ts';

// Buttons that show only an icon, in a real browser on the pretend fluxd: how large they are, where they
// stand, and that their names come up. Run by `pnpm run e2e`, which builds the relay.

// Those that can be seen now and show nothing but an icon.
const icons = `[...document.querySelectorAll('button:has(svg)')]
  .filter((one) => one.checkVisibility() && one.innerText.trim() === '')`;
const tooSmall = `${icons}.map((one) => [one.ariaLabel, one.getBoundingClientRect()])
  .filter(([, { width, height }]) => width < 44 || height < 44)
  .map(([name, { width, height }]) => [name, width, height].join(' '))`;

// How far the drawing of Copy stands from the edge of its message, at the side where it belongs.
const besideEdge = `[...document.querySelectorAll('.does')].map((row) => {
  const drawn = row.querySelector('.icon-copy path').getBoundingClientRect();
  const message = row.previousElementSibling.getBoundingClientRect();
  const isOperators = row.previousElementSibling.matches('.me');
  return isOperators ? message.right - drawn.right : drawn.left - message.left;
})`;
const isWhole = `[...document.querySelectorAll('.does button')].every((one) => {
  const [its, item] = [one, one.closest('.item')].map((each) => each.getBoundingClientRect());
  return its.left >= item.left && its.right <= item.right && its.left >= 0 && its.right <= innerWidth;
})`;

const isInLine = async (browser: Browser): Promise<void> => {
  const gaps = await say<number[]>(browser, besideEdge);
  assert.ok(gaps.length > 1);
  assert.deepEqual(
    gaps.filter((gap) => Math.abs(gap) > 0.6),
    [],
  );
  assert.ok(await say<boolean>(browser, isWhole), 'nothing of a button is cut off');
};

// A turn of a hundred steps, so that it is still there when it is looked at.
const works = async (page: Page): Promise<void> => {
  await page.press('Check the guide');
  await page.write('Message', 'long');
  await page.press('Send');
  await page.reach('[aria-label="Stop"]');
};

await test(
  'on a phone each is large enough, and Copy is in line with its message',
  { timeout: 50_000 },
  async (t) => {
    const { browser, page, look } = await openDemo(t, 'phone');
    const check = async (name: string): Promise<void> => {
      await look(`icons-${name}`);
      assert.deepEqual(await say(browser, tooSmall), [], name);
    };
    await page.reach('.main');
    await check('list');
    await page.press('Sort the inbox rules');
    await page.reach('[aria-label="Edit"]');
    await check('waits');
    await isInLine(browser);
    await page.press('Back');
    await works(page);
    await check('works');
    await page.press('Back');
    await page.press('New session');
    await page.reach('.quiet');
    await check('start');
    const tip = `document.querySelector('.tip').checkVisibility()`;
    assert.equal(await say(browser, tip), false, 'a finger brings up no name');
  },
);

// In the details: what runs in the background, and a command at the terminal while it runs and after it.
const inDetails = async ({ browser, page, look }: World): Promise<void> => {
  const check = async (name: string): Promise<void> => {
    await look(`icons-${name}`);
    assert.deepEqual(await say(browser, tooSmall), [], name);
  };
  await page.reach('.main');
  await page.press('Preview of the new site');
  await page.press('Details');
  await page.press('Overview');
  await page.press('Subagents');
  await page.press('Processes');
  await page.reach('[aria-label^="Stop"]');
  await check('background');
  await page.press('Terminal');
  // It runs until it is stopped.
  await page.write('Command', 'sleep 600');
  await page.press('Run');
  await page.reach('.tin [aria-label="Stop"]');
  await check('runs');
  await page.press('Stop');
  await page.reach('.tin [aria-label="Run"]');
  // For a moment the button takes no press, as that may have been meant for Stop.
  await page.write('Command', 'ls');
  await key(browser, 'Enter');
  await page.reach('.typed [aria-label^="Copy"]');
  await check('ran');
};
await test('on a phone those of the details are large enough', { timeout: 50_000 }, async (t) => {
  await inDetails(await openDemo(t, 'phone'));
});

// What it says, and where it stands, if it is whole in the window.
const tipNow = `(() => {
  const tip = document.querySelector('.tip:popover-open');
  const { left, right, top, bottom, width, height } = tip?.getBoundingClientRect() ?? {};
  const isWhole = tip && left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
  return isWhole ? { says: tip.innerText, clip: { x: left, y: top, width, height, scale: 1 } } : { says: '' };
})()`;
// By the picture, as the browser finds nothing beside a window that is open, also not what lies over it.
const names = async (browser: Browser, name: string): Promise<void> => {
  const { says, clip } = await say<{ says: string; clip?: object }>(browser, tipNow);
  assert.equal(says, name);
  const without = `document.querySelector('.tip').style.visibility`;
  const seen = await browser.ask('Page.captureScreenshot', { clip });
  await say(browser, `${without} = 'hidden'`);
  const bare = await browser.ask('Page.captureScreenshot', { clip });
  await say(browser, `${without} = ''`);
  assert.notEqual(seen.data, bare.data, `"${name}" lies over all else`);
};
// Until what was scrolled has told of it.
const drawnTwice = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`;
const hover = async (browser: Browser, selector: string): Promise<void> => {
  const middle = `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector('${selector}').getBoundingClientRect())`;
  const at = await say<object>(browser, middle);
  await browser.ask('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
};

await test(
  'the name comes up with the mouse and with the keyboard',
  { timeout: 50_000 },
  async (t) => {
    const { browser, page, look } = await openDemo(t, 'usual');
    await page.reach('.main');
    await hover(browser, '[aria-label="New session"]');
    await page.reach('.tip:popover-open');
    await names(browser, 'New session');
    await hover(browser, '.main');
    await page.lacks('.tip:popover-open');

    await page.press('Sort the inbox rules');
    await page.reach('[aria-label="Edit"]');
    await isInLine(browser);
    await look('icons-chat');
    await page.press('Details');
    await page.reach('[aria-label="Close details"]');
    await say(browser, `document.querySelector('[aria-label="Expand details"]').focus()`);
    await key(browser, 'Tab');
    await page.reach('.tip:popover-open');
    await names(browser, 'Close details');
    await look('icons-tip');
    await page.press('Close details');

    await page.press('Search');
    await page.write('Search sessions', 'de');
    await page.shows('Devices');
    await look('icons-search');
    await hover(browser, '[aria-label="Close search"]');
    await page.reach('.tip:popover-open');
    await names(browser, 'Close search');

    // A chat that scrolls does not move this button. It counts from its end, so further up is less than 0.
    await page.press('Close search');
    await page.press('Check the guide');
    await page.sees('.ag', 'Page 90 is right.');
    await say(browser, `document.querySelector('[aria-label="Details"]').focus()`);
    await key(browser, 'Tab');
    await key(browser, 'Tab', 8);
    await page.reach('.tip:popover-open');
    await say(browser, `document.querySelector('.msgs').scrollTop = -200`);
    await browser.ask('Runtime.evaluate', { expression: drawnTwice, awaitPromise: true });
    assert.equal(await say(browser, `document.querySelector('.msgs').scrollTop`), -200);
    await names(browser, 'Details');
  },
);

// The command ends by itself while the name of Stop is up: with the keyboard at it, and with the mouse.
await test('the name changes with what the button does', { timeout: 50_000 }, async (t) => {
  const { browser, page } = await openDemo(t, 'usual');
  await page.press('Preview of the new site');
  await page.press('Details');
  await page.press('Terminal');
  const ends = async (reachIt: () => Promise<void>): Promise<void> => {
    await page.write('Command', 'sleep 5');
    await key(browser, 'Enter');
    await page.reach('.tin [aria-label="Stop"]');
    await reachIt();
    await page.reach('.tip:popover-open');
    await names(browser, 'Stop');
    await page.reach('.tin [aria-label="Run"]');
    await names(browser, 'Run');
  };
  await ends(() => key(browser, 'Tab'));
  await ends(() => hover(browser, '.tin [aria-label="Stop"]'));
});
