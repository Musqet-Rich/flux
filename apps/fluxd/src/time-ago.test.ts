import { expect, test } from 'vitest';

import { timeAgo } from './time-ago.ts';

const minute = 60_000;

test.each([
  [-5, 'just now'],
  [0.9, 'just now'],
  [1, '1 min ago'],
  [119, '119 min ago'],
  [120, '2 hours ago'],
  [48 * 60 - 1, '47 hours ago'],
  [48 * 60, '2 days ago'],
])('what was %d minutes before is "%s"', (minutes, words) => {
  const now = 10_000 * minute;
  expect(timeAgo(now - minutes * minute, now)).toBe(words);
});
