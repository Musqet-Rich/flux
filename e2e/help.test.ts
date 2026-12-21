import { expect } from '@playwright/test';

import { stackTest as test } from './stack-test.ts';

// The Help page against a real daemon, on a phone's width (ADR 0063 § 10): the header's Help
// button opens /help, the page shows the manual the daemon answers to `manual.read` (its own
// bundled text, the app having no copy), the index's entries scroll to their headings, and
// nothing is wider than the screen.

const overflow = `(() => {
  const el = document.querySelector('.app');
  return el === null ? null : el.scrollWidth - el.clientWidth;
})()`;

test('Help shows the daemon manual with a working index on a phone', async ({ page, stack }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(stack.pwaUrl);
  await page.getByLabel('Or paste the link').fill(stack.pairingUrl);
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page).toHaveURL(/\/help$/u);
  const index = page.getByRole('navigation', { name: 'Manual contents' });
  await expect(index.getByRole('heading')).toHaveText('The Flux manual');
  const updating = index.getByRole('button', { name: 'Updating', exact: true });
  const heading = page.locator('#manual-updating h2');
  await expect(heading).not.toBeInViewport();
  await updating.click();
  await expect(heading).toBeInViewport();
  await expect(page).toHaveURL(/\/help$/u);
  await expect(page.getByLabel('Ask a question about Flux')).toBeVisible();
  expect(await page.evaluate(overflow)).toBe(0);
});
