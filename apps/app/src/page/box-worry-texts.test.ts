import { expect, test } from 'vitest';

import { boxWorryTexts } from './box-worry-texts.ts';

const hour = 60 * 60_000;
const info = { version: '3.0.0', features: [] };

test('a box with nothing wrong, or that has said nothing yet, needs no words', () => {
  expect(boxWorryTexts(undefined, 0)).toEqual([]);
  expect(boxWorryTexts({ ...info, diskLow: null, opensRefused: null }, 0)).toEqual([]);
});

test('says since when, and what to do', () => {
  const texts = boxWorryTexts({ ...info, diskLow: hour, opensRefused: 3 * hour }, 3 * hour);
  expect(texts).toEqual([
    expect.stringMatching(/^Little disk space is left\. This was seen first 2h ago\. Make room/u),
    expect.stringMatching(
      /and were refused another one just now\. You can still open sessions yourself\./u,
    ),
  ]);
});
