import { expect, test } from 'vitest';

import { messageTime } from './message-time.ts';

// Local dates throughout, so the expectations hold in any time zone the tests run in.
const now = new Date(2026, 11, 5, 15, 0);
const iso = (...parts: [number, number, number, number, number]): string =>
  new Date(...parts).toISOString();

test("today's message shows HH:MM, the full date and time in the title", () => {
  const t = messageTime(iso(2026, 11, 5, 9, 7), now, 'en-GB');
  expect(t?.short).toBe('09:07');
  expect(t?.full).toContain('5 December 2026');
  expect(t?.full).toContain('09:07:00');
});

test('an earlier day adds the day and month, an earlier year the year too', () => {
  expect(messageTime(iso(2026, 11, 4, 23, 59), now, 'en-GB')?.short).toBe('4 Dec, 23:59');
  expect(messageTime(iso(2025, 11, 31, 8, 30), now, 'en-GB')?.short).toBe('31 Dec 2025, 08:30');
});

test('the clock is 24-hour in any locale, and just past midnight reads 00', () => {
  expect(messageTime(iso(2026, 11, 5, 15, 4), now, 'en-US')?.short).toBe('15:04');
  expect(messageTime(iso(2026, 11, 5, 0, 5), now, 'en-US')?.short).toBe('00:05');
  expect(messageTime(iso(2026, 11, 5, 0, 5), now, 'en-US')?.full).not.toMatch(/AM|PM/u);
});

test('a message from just before midnight is not today once the day turns', () => {
  const late = iso(2026, 11, 5, 23, 58);
  expect(messageTime(late, new Date(2026, 11, 5, 23, 59), 'en-GB')?.short).toBe('23:58');
  expect(messageTime(late, new Date(2026, 11, 6, 0, 1), 'en-GB')?.short).toBe('5 Dec, 23:58');
});

test("an earlier day follows the locale's own order", () => {
  expect(messageTime(iso(2026, 11, 4, 23, 59), now, 'en-US')?.short).toBe('Dec 4, 23:59');
});

test('a timestamp that does not parse shows nothing', () => {
  expect(messageTime('not a time', now)).toBeNull();
  expect(messageTime('', now)).toBeNull();
});
