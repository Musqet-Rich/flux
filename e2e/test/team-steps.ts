import type { Page } from './page.ts';

const start = async (page: Page, title: string): Promise<void> => {
  await page.press('New');
  await page.write('Message', title);
  await page.press('Start');
  await page.shows(`re: ${title}`);
};

// Makes the open session the Director, in its details.
const makeDirector = async (page: Page): Promise<void> => {
  await page.press('Session');
  await page.press('Make it the Director');
  await page.shows('Have no Director');
};

export const teamSteps = { start, makeDirector };
