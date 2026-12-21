import { expect, test } from 'vitest';

import { processAge } from './process-age.ts';

const start = '2026-12-21T10:00:00Z';
const at = (ms: number): number => Date.parse(start) + ms;

test.each([
  [0, '<1m'],
  [59_000, '<1m'],
  [-5_000, '<1m'],
  [60_000, '1m'],
  [59 * 60_000 + 59_000, '59m'],
  [3_600_000, '1h'],
  [3_600_000 + 5 * 60_000, '1h 5m'],
  [86_400_000, '1d'],
  [2 * 86_400_000 + 3 * 3_600_000 + 59 * 60_000, '2d 3h'],
])('a process %d ms old reads %s', (ms, expected) => {
  expect(processAge.format(start, at(ms))).toBe(expected);
});

test('a start that does not parse reads as nothing', () => {
  expect(processAge.format('soon', at(0))).toBe('');
});
