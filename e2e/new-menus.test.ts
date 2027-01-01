import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import type { Browser } from './test/browser.ts';
import { lookOver } from './test/look-over.ts';
import type { World } from './test/new-world.ts';
import { begin, largest, long, narrow, say } from './test/new-world.ts';

// The menus of the screen for a new session, in a real browser on the pretend fluxd: how they open and
// close, where the keyboard is then, and that they fit. Run by `pnpm run e2e`, which builds the relay.

const codes = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, ' ': 32 };
const texts: Partial<Record<keyof typeof codes, object>> = {
  Enter: { text: '\r' },
  ' ': { text: ' ' },
};
// `modifiers`: 8 is Shift.
const key = async ({ ask }: Browser, name: keyof typeof codes, modifiers = 0): Promise<void> => {
  const pressed = { key: name, code: name, windowsVirtualKeyCode: codes[name], modifiers };
  const text = texts[name] ?? {};
  await ask('Input.dispatchKeyEvent', { type: 'keyDown', ...pressed, ...text });
  await ask('Input.dispatchKeyEvent', { type: 'keyUp', ...pressed });
};

const open = ':is(.new-menu:popover-open, .new-menu[open])';
// What the keyboard is at: the name of the line, or else of the button.
const at = `(({ activeElement: one }) => one.closest('label')?.querySelector('bdi')?.innerText ?? one.ariaLabel ?? one.tagName)(document)`;
const row = `[...document.querySelectorAll('.quiet')].map((one) => one.ariaLabel)`;

const bySpace = async (t: TestContext, { browser, page }: World, repo: string): Promise<void> => {
  t.diagnostic('Space does the same on the line where the keyboard is');
  await key(browser, ' ');
  await page.reach(open);
  await key(browser, ' ');
  await page.lacks(open);
  assert.equal(await say(browser, at), `Repo: ${repo}`);
};

const pastTyped = async (t: TestContext, { browser, page }: World): Promise<void> => {
  t.diagnostic('the arrow keys go past what was typed, and it is there again');
  await page.pick('Repo:', 'Another folder');
  await page.write('Folder', '/work/shop');
  await say(browser, `document.querySelector('.new-menu:popover-open input:checked').focus()`);
  await key(browser, 'ArrowDown');
  assert.equal(await say(browser, at), 'No repo');
  await key(browser, 'ArrowUp');
  const typed = `document.querySelector('.new-menu:popover-open input[type="text"]').value`;
  assert.equal(await say(browser, typed), '/work/shop');
  await key(browser, 'ArrowDown');
  await key(browser, 'Escape');
  await page.lacks(open);
};

const goesOn = async (t: TestContext, { browser, page }: World): Promise<void> => {
  t.diagnostic('the keyboard that goes on closes it');
  await page.press('Model:');
  await page.reach(open);
  // Over the efforts.
  await key(browser, 'Tab');
  await page.reach(open);
  await key(browser, 'Tab');
  await page.lacks(open);

  t.diagnostic('backwards too');
  await page.press('Model:');
  await page.reach(open);
  await key(browser, 'Tab', 8);
  assert.match(await say<string>(browser, at), /^Model: /u);
  await page.reach(open);
  await key(browser, 'Tab', 8);
  await page.lacks(open);
};

await test('the menus with the keyboard', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'usual');
  const { browser, page, look } = world;
  await look('closed');
  await page.press('Model:');
  await page.reach(open);
  const first = await say<string>(browser, at);
  assert.match(first, /^Default: /u);
  await key(browser, 'ArrowDown');
  assert.notEqual(await say(browser, at), first);
  const ring = `getComputedStyle(document.activeElement.closest('label')).outlineStyle`;
  assert.equal(await say(browser, ring), 'solid', 'the line where the keyboard is has a ring');
  assert.deepEqual(await lookOver({ ...browser, isTouched: true }, 'usual-new-ring'), []);
  await page.reach(open);
  await key(browser, 'Escape');
  await page.lacks(open);
  assert.match(await say<string>(browser, at), /^Model: /u);

  t.diagnostic('Enter opens it, and on a line of the repos it chooses and closes');
  await say(browser, `document.querySelector('.quiet[aria-label^="Repo:"]').focus()`);
  await key(browser, 'Enter');
  await page.reach(open);
  await key(browser, 'ArrowDown');
  const repo = await say<string>(browser, at);
  await page.reach(open);
  await key(browser, 'Enter');
  await page.lacks(open);
  assert.equal(await say(browser, at), `Repo: ${repo}`);

  await bySpace(t, world, repo);
  await pastTyped(t, world);

  t.diagnostic('a press on its own button closes it, and so does one beside it');
  await page.press('More');
  await page.reach(open);
  await page.press('More');
  await page.lacks(open);
  await page.press('More');
  await page.reach(open);
  await page.press('Repo:');
  await page.sees(`${open} h4`, 'Repo');
  await page.write('Message', 'Mend the login page now');
  await page.lacks(open);

  await goesOn(t, world);
});

await test('each open menu beside its button', { timeout: 120_000 }, async (t) => {
  const { browser, page } = await begin(t, 'usual');
  // Tab goes out of a menu, which closes it, so the look does without.
  const still = { ...browser, isTouched: true };
  const looked = async (menu: string, name: string): Promise<void> => {
    await page.press(menu);
    await page.reach(open);
    const wrong = await lookOver(still, `usual-new-${name}`);
    assert.deepEqual([...wrong, ...browser.errors], []);
    await page.reach(open);
    await page.shut(menu);
  };
  await looked('Box:', 'box-menu');
  await looked('Repo:', 'repo-menu');
  await looked('Model:', 'model-menu');
  await looked('More', 'more-menu');
});

await test('the menus are sheets on a phone, and the row fits', { timeout: 120_000 }, async (t) => {
  const { browser, page, look } = await begin(t, 'phone');
  const width = 320;
  await narrow(browser, width);
  await largest(browser);
  await look('closed');
  await page.pick('Repo:', 'Another folder');
  await page.write('Folder', long);
  await look('repo-sheet');
  const edges = await say<number[]>(
    browser,
    `(({ left, right, bottom, top }) => [left, right, bottom, top])(document.querySelector('.new-menu[open]').getBoundingClientRect())`,
  );
  assert.deepEqual(edges.slice(0, 3), [0, width, 640]);
  assert.ok((edges[3] ?? 0) >= 640 * 0.14, 'it leaves the top of the page free');
  await page.shut('Repo:');
  assert.ok((await say<string[]>(browser, row)).includes(`Repo: the folder ${long}`));
  const sizes = await say<number[][]>(
    browser,
    `[...document.querySelectorAll('.quiet')].map((one) => one.getBoundingClientRect()).map(({ width, height, right }) => [width, height, right])`,
  );
  for (const [wide = 0, high = 0, right = 0] of sizes) {
    assert.ok(wide >= 44 && high >= 44, 'large enough for a finger');
    assert.ok(right <= width, 'on the screen');
  }
  await look('long-folder');
  const sheet = async (menu: string, name: string): Promise<void> => {
    await page.press(menu);
    await page.reach(open);
    await look(name);
    await page.shut(menu);
  };
  await sheet('Model:', 'model-sheet');
  await sheet('More', 'more-sheet');
});
