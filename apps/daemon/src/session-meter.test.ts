import { expect, test } from 'vitest';

import type { MeterReading } from './session-meter.ts';
import { sessionMeter } from './session-meter.ts';

// The meter's line (docs/protocol.md § 7 Session meter): a reading, with any unknown part left out.

const context = { tokens: 142_400, high: 150_000 };

test.each([
  [{ context }, 'meter: ctx 142k / 150k'],
  [
    { context, span: { ms: 47 * 60_000 + 59_000, tokens: 3_140_000, from: 'compaction' } },
    'meter: ctx 142k / 150k, 47 min and 3.1M tokens since last compaction',
  ],
  [
    { span: { ms: 125 * 60_000, tokens: 812, from: 'clear' } },
    'meter: 2 h 5 min and 812 tokens since /clear',
  ],
  [{ span: { ms: 30_000, tokens: 0, from: 'start' } }, 'meter: 0 min since the session started'],
  [
    { context, span: { ms: 60_000, tokens: 999_499, from: 'compaction' } },
    'meter: ctx 142k / 150k, 1 min and 999k tokens since last compaction',
  ],
  [
    { context, span: { ms: 60_000, tokens: 999_500, from: 'compaction' } },
    'meter: ctx 142k / 150k, 1 min and 1.0M tokens since last compaction',
  ],
] satisfies [MeterReading, string][])('%j reads %s', (reading, expected) => {
  expect(sessionMeter.line(reading)).toBe(expected);
});

test('nothing known is no line', () => {
  expect(sessionMeter.line({})).toBeNull();
});
