import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { stackTest as test } from './stack-test.ts';
import type { Stack } from './start-stack.ts';

// The page itself never scrolls: a list or a page of text longer than the window scrolls inside
// its own area. Only a real browser lays out what breaks this, a `.visually-hidden` label (it is
// absolutely positioned) whose scroller is not its containing block, so it lengthens the document
// from below the fold.

const desktop = { width: 1280, height: 300 };
const phone = { width: 375, height: 300 };
const sessions = 9;

// How far each runs past its own height, and the two past their width. A string, as in
// flow.test.ts: the harness has no DOM types. `area` is the scroller on screen that should hold
// the length.
const overrun = (area: string): string => `(() => {
  const over = (el) => el.scrollHeight - el.clientHeight;
  const wide = (el) => el.scrollWidth - el.clientWidth;
  const root = document.documentElement;
  const shown = [...document.querySelectorAll('${area}')].find((el) => el.clientHeight > 0);
  if (shown === undefined) return { page: over(root), area: 0, sideways: wide(root) };
  return { page: over(root), area: over(shown), sideways: wide(root) + wide(shown) };
})()`;

const expectOnlyAreaScrolls = async (page: Page, area: string): Promise<void> => {
  await expect
    .poll(async () => (await page.evaluate<{ area: number }>(overrun(area))).area)
    .toBeGreaterThan(0);
  expect(await page.evaluate(overrun(area))).toMatchObject({ page: 0, sideways: 0 });
};

const pair = async (page: Page, stack: Stack): Promise<void> => {
  await page.goto(stack.pwaUrl);
  await page.getByLabel('Or paste the link').fill(stack.pairingUrl);
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
};

const startSession = async (page: Page, branch: string): Promise<void> => {
  await page.locator('#tree-sidebar').getByRole('button', { name: 'New session' }).click();
  await page.getByLabel('Repository').selectOption({ label: 'demo' });
  await page.getByLabel('Branch').fill(branch);
  await page.getByLabel('First message').fill('go');
  await page.getByRole('button', { name: 'Start agent' }).click();
  await expect(page.locator('.toolbar .branch')).toHaveText(`(${branch})`);
  await expect(page.locator('.timeline').getByText('Agent idle')).toBeVisible();
};

// One after another: each is started from the screen the last one opened.
const startSessions = async (page: Page, count: number): Promise<void> => {
  if (count === 0) return;
  await startSessions(page, count - 1);
  await startSession(page, `e2e/scroll-${count}`);
};

test('a session panel longer than the window scrolls inside itself', async ({ page, stack }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await pair(page, stack);
  await startSessions(page, sessions);
  // Unread is what this tab has not seen, so another tab writes to a session low in the list; the
  // last row is the one open here.
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 1280, height: 812 });
  await other.goto(stack.pwaUrl);
  const rows = other.locator('#tree-sidebar .open');
  await expect(rows).toHaveCount(sessions);
  await rows.nth(sessions - 2).click();
  await other.getByPlaceholder('Message the agent').fill('again');
  await other.locator('.composer textarea').press('ControlOrMeta+Enter');
  await page.bringToFront();
  const unread = page.locator('#tree-sidebar .unread').last();
  await expect(unread).toBeVisible();
  await page.setViewportSize(desktop);
  await expect(unread).not.toBeInViewport();
  await expectOnlyAreaScrolls(page, '.tree > .list');
  await page.setViewportSize(phone);
  await page.locator('#drawer-tree-button').click();
  await expectOnlyAreaScrolls(page, '.tree > .list');
});

test('the Help page scrolls inside itself', async ({ page, stack }) => {
  await pair(page, stack);
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page.locator('#manual-updating h2')).toBeAttached();
  await page.setViewportSize(desktop);
  await expectOnlyAreaScrolls(page, '.help > .body');
  await page.setViewportSize(phone);
  await expectOnlyAreaScrolls(page, '.help > .body');
});

// A report's Markdown is the one text in the chat outside a positioned bubble. The captured one is
// short, so a tall row goes in by hand, then a label like a code span's at its foot: what the label
// alone adds to the chat, and to the screen around it (which hides its overflow, so the page would
// not tell).
const labelAdds = (parent: string): string => `(() => {
  const timeline = document.querySelector('.timeline');
  const log = timeline.parentElement;
  const row = document.createElement('div');
  row.style.cssText = 'flex: none; height: 3000px';
  document.querySelector('${parent}').append(row);
  const before = { chat: timeline.scrollHeight, screen: log.scrollHeight };
  const label = document.createElement('span');
  label.className = 'visually-hidden';
  label.textContent = 'code';
  label.style.marginTop = '2990px';
  row.append(label);
  return { chat: timeline.scrollHeight - before.chat, screen: log.scrollHeight - before.screen };
})()`;

test.describe('with a subagent report', () => {
  test.use({
    capture: fileURLToPath(
      new URL('../apps/daemon/test/fixtures/claude/session-subagents.jsonl', import.meta.url),
    ),
  });

  test('a chat and an opened report scroll inside themselves', async ({ page, stack }) => {
    await page.setViewportSize({ width: 1280, height: 812 });
    await pair(page, stack);
    await startSession(page, 'e2e/chat');
    const report = page.locator('.timeline .disclosure:has(.detail.report)').first();
    await report.locator('summary').click();
    await expect(report.locator('.detail.report')).toBeVisible();
    expect(await page.evaluate(labelAdds('.timeline .detail.report'))).toEqual({
      chat: 0,
      screen: 0,
    });
    expect(await page.evaluate(labelAdds('.timeline'))).toEqual({ chat: 0, screen: 0 });
  });
});

// What a finger 4px right of the divider's bar lands on.
const besideDivider = `(() => {
  const bar = document.querySelector('[role="separator"]').getBoundingClientRect();
  return document.elementFromPoint(bar.right + 4, bar.top + bar.height / 2).getAttribute('role');
})()`;

// A code span a paragraph, then a table wider than the window with one in every cell.
const cells = Array.from({ length: 12 }, (_, i) => `\`a_long_column_name_${i}\``).join(' | ');
const doc = [
  ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i} names \`code\`.\n`),
  `| ${cells} |`,
  `|${' --- |'.repeat(12)}`,
  `| ${cells} |`,
].join('\n');

test('a Markdown file in the Shared tab scrolls inside itself', async ({ page, stack }) => {
  await mkdir(stack.sharedFolder, { recursive: true });
  await writeFile(join(stack.sharedFolder, 'long.md'), doc);
  await page.setViewportSize({ width: 1280, height: 812 });
  await pair(page, stack);
  await startSession(page, 'e2e/shared');
  await page.getByRole('button', { name: 'Changes' }).click();
  await page.getByRole('button', { name: 'Shared', exact: true }).click();
  await page.locator('.shared').getByRole('button', { name: 'long.md' }).first().click();
  await expect(page.locator('.shared .table')).toBeAttached();
  await page.setViewportSize(desktop);
  await expectOnlyAreaScrolls(page, '.shared > .body');
  // The scroller does not cover the divider's grab area, which reaches out over the pane's edge.
  expect(await page.evaluate(besideDivider)).toBe('separator');
  await page.setViewportSize(phone);
  await expectOnlyAreaScrolls(page, '.shared > .body');
});
