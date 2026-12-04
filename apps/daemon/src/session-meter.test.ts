import { expect, test } from 'vitest';

import { sessionMeter } from './session-meter.ts';

// The meter's line (docs/protocol.md § 7 Session meter): a reading, with any unknown part left out.

const context = { tokens: 142_400, high: 150_000 };

test.each([
  [{ context }, 'meter: ctx 142k / 150k'],
  [
    { context, run: { ms: 47 * 60_000 + 59_000, tokens: 3_140_000 } },
    'meter: ctx 142k / 150k, 47 min on task, 3.1M tokens',
  ],
  [{ run: { ms: 125 * 60_000, tokens: 812 } }, 'meter: 2 h 5 min on task, 812 tokens'],
  [{ run: { ms: 30_000, tokens: 0 } }, 'meter: 0 min on task'],
  [
    { context, run: { ms: 60_000, tokens: 999_499 } },
    'meter: ctx 142k / 150k, 1 min on task, 999k tokens',
  ],
  [
    { context, run: { ms: 60_000, tokens: 999_500 } },
    'meter: ctx 142k / 150k, 1 min on task, 1.0M tokens',
  ],
])('%j reads %s', (reading, expected) => {
  expect(sessionMeter.line(reading)).toBe(expected);
});

test('nothing known is no line', () => {
  expect(sessionMeter.line({})).toBeNull();
});
