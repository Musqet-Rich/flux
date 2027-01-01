import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { World } from './test/new-world.ts';
import { begin, largest, long, narrow, say } from './test/new-world.ts';
import { oneBox } from './test/one-box.ts';

// The row of menus below the message of a new session, on a phone in a real browser: one line, and what
// has no room in it ends in dots. Run by `pnpm run e2e`, which builds the relay.

// In how many lines the row stands, what of it is over an edge or cut off without dots or too small for a
// finger, and what each button shows, with dots at the end of what is cut.
const rowNow = `(() => {
  const all = [...document.querySelectorAll('.quiet')];
  const boxes = all.map((one) => one.getBoundingClientRect());
  // To a part of a pixel, as that is enough for the dots.
  const isCut = (one) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    return words.getBoundingClientRect().width > one.getBoundingClientRect().width + 0.02;
  };
  const hasDots = (one) => getComputedStyle(one).textOverflow === 'ellipsis' && one.clientWidth > 14;
  return {
    lines: new Set(boxes.map(({ top }) => top)).size,
    wrong: [
      ...all.filter((one, at) => one.scrollWidth > one.clientWidth || boxes[at].right > innerWidth - 8 || boxes[at].left < 8 || boxes[at].width < 44 || boxes[at].height < 44),
      ...all.flatMap((one) => [...one.querySelectorAll('.ell')]).filter((one) => isCut(one) && !hasDots(one)),
    ].map((one) => one.outerHTML),
    shown: all.map((one) => [...one.querySelectorAll('.ell')].map((text) => text.innerText + (isCut(text) ? '…' : '')).join(' ')),
  };
})()`;
interface Row {
  lines: number;
  wrong: string[];
  shown: string[];
}

const isTwoLines = ({ lines, shown }: Row): void => {
  assert.ok(lines <= 2);
  assert.match(shown.join(), /(?:Opus 5\.6|Large 1|Made) Default,/u, 'what it runs on can be read');
};
// Only the largest text may take a second one.
const isOneLine = (now: Row, isLargest: boolean): void => {
  isTwoLines(now);
  assert.ok(now.lines === 1 || isLargest);
};

// The names in the menus for the place: whole, or at least with room for a few letters.
const places = `[...document.querySelectorAll('.quiet-place .ell')].map((one) => one.getBoundingClientRect().width)`;

// Looks at the row on a usual phone and a narrow one, in the usual size of the text and in the largest.
const atEach = async (
  { browser, look }: World,
  name: string,
  check: (now: Row, isLargest: boolean) => void,
): Promise<void> => {
  const lookAt = async (width: number, size: string): Promise<void> => {
    await narrow(browser, width);
    await look(`new-row-${name}-${String(width)}${size}`);
    const now = await say<Row>(browser, rowNow);
    assert.deepEqual(now.wrong, [], `${name} at ${String(width)}${size}`);
    check(now, size !== '');
  };
  await lookAt(390, '');
  await lookAt(320, '');
  await largest(browser);
  await lookAt(390, '-largest');
  await lookAt(320, '-largest');
  await say(browser, `document.documentElement.style.removeProperty('--fs')`);
};

await test('with one box the row is one line on a phone', { timeout: 180_000 }, async (t) => {
  const world = await begin(t, 'phone', [oneBox]);
  const { page } = world;
  await atEach(world, 'one-box', (now, isLargest) => {
    isOneLine(now, isLargest);
    assert.deepEqual(now.shown, ['No repo', 'Opus 5.6 Default', ''], 'usual names stand in full');
  });
  await page.pick('Repo:', 'fieldnotes');
  await atEach(world, 'repo', isOneLine);
  await page.press('Repo:');
  await page.write('Branch', 'mend/the-login-page-for-good');
  await page.shut('Repo:');
  await atEach(world, 'branch', isOneLine);
  await page.pick('Repo:', 'A repo by its address');
  await page.shut('Repo:');
  await atEach(world, 'mark', isOneLine);
  await page.pick('Repo:', 'Another folder');
  await page.write('Folder', long);
  await page.shut('Repo:');
  await atEach(world, 'long-folder', isOneLine);
  await page.pick('More', 'Pi');
  await page.shut('More');
  await atEach(world, 'pi', isOneLine);
});

await test('with more boxes it is two lines at most', { timeout: 120_000 }, async (t) => {
  const world = await begin(t, 'phone');
  const { page } = world;
  await atEach(world, 'more-boxes', isTwoLines);
  await page.pick('Repo:', 'Another folder');
  await page.write('Folder', long);
  await page.shut('Repo:');
  await atEach(world, 'more-boxes-long-folder', isTwoLines);
});

await test(
  'beside the list the column is as narrow as a phone, and the box and the repo can be read',
  { timeout: 120_000 },
  async (t) => {
    const world = await begin(t, 'phone');
    const { browser, page, look } = world;
    const lookAt = async (name: string): Promise<void> => {
      await look(`new-row-${name}`);
      const now = await say<Row>(browser, rowNow);
      assert.deepEqual(now.wrong, [], name);
      isTwoLines(now);
      assert.deepEqual(now.shown.slice(0, 2), ['Harbour', 'No repo'], name);
    };
    await page.pick('More', 'Lead: Export rounding');
    // By all of its name now, as the list has "More for" each session.
    await page.shut('More: Under');
    await page.lacks('.new-menu[open]');
    await narrow(browser, 770);
    await lookAt('770');
    await largest(browser);
    await lookAt('770-largest');
    await narrow(browser, 1280);
    await lookAt('1280-largest');

    t.diagnostic('a long folder leaves the box its name, and keeps some letters of its own');
    await narrow(browser, 770);
    await page.pick('Repo:', 'Another folder');
    await page.write('Folder', long);
    // Beside the list it is a menu, and has no button to close it.
    await page.press('Repo:');
    await page.lacks('.new-menu:popover-open');
    const [box = 0, folder = 0] = await say<number[]>(browser, places);
    assert.ok(box > 50, `the box has ${String(box)} px`);
    assert.ok(folder > 50, `the folder has ${String(folder)} px`);

    t.diagnostic('beside a long name of the box some letters of the folder stay too');
    await narrow(browser, 390);
    const longBox = `document.querySelector('.quiet-place .ell').textContent = 'the-old-laptop-in-the-workshop-upstairs'`;
    await say(browser, longBox);
    const [longer = 0, rest = 0] = await say<number[]>(browser, places);
    assert.ok(longer > 100 && rest > 70, `${String(longer)} and ${String(rest)} px`);
  },
);
