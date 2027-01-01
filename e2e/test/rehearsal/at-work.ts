import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '../page.ts';
import { steps } from '../steps.ts';

// What a person does in the app during a rehearsal.

const begin = async (page: Page): Promise<void> => {
  await page.press('New');
  await page.write('Message', 'begin');
  await page.press('Start');
  await page.shows('re: begin');
};

const says = async (page: Page, text: string): Promise<void> => {
  await steps.send(page, text);
  await page.shows(`re: ${text}`);
};

// An agent that opens another one, and a file each way. `folder` is one of this test.
const day = async (page: Page, folder: string): Promise<void> => {
  await begin(page);
  await page.press('Session');
  await page.press('Make it the Director');
  await page.shows('Have no Director');
  await steps.send(page, 'Have help.\nopen: Helper\n  Say hello.');
  await page.shows('Team of 1');
  const file = join(folder, 'up.txt');
  writeFileSync(file, 'from here\n');
  await page.give('Attach files', file);
  await page.shows('up.txt');
  await says(page, 'look at this file');
  await steps.send(page, 'table please');
  const table = await page.download('A file for you: planets.csv', 'planets.csv');
  assert.match(table, /^planet,moons\n/u);
};

// A turn that goes on until it is cut.
const longTurn = async (page: Page): Promise<void> => {
  await steps.send(page, 'wait for me');
  await page.shows('begun: wait for me');
};

// On a box that is no service.
const update = async (page: Page, box: string, version: string): Promise<void> => {
  await page.press('Settings');
  await page.press('Boxes');
  await page.press(box);
  await page.press('Look for a newer version');
  await page.press(`Update to ${version}`);
  await page.sees('.box-update output', `Version ${version} is there, and runs once somebody`);
  await page.press('Close settings');
};

export const atWork = { begin, says, day, longTurn, update };
