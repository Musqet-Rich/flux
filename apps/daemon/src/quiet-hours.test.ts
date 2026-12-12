import { expect, test } from 'vitest';

import { quietHours } from './quiet-hours.ts';

// ADR 0060 § 3: quiet hours in the box's local time zone, wrapping midnight, and a mute.

const at = (hour: number, minute = 0): number => new Date(2026, 11, 12, hour, minute).getTime();

test('quiet hours that wrap midnight hold from `from` until just before `to`', () => {
  const settings = { quietHours: { from: '22:00', to: '07:30' }, mutedUntil: null };
  expect(quietHours(settings, at(21, 59))).toBe(false);
  expect(quietHours(settings, at(22))).toBe(true);
  expect(quietHours(settings, at(0, 15))).toBe(true);
  expect(quietHours(settings, at(7, 29))).toBe(true);
  expect(quietHours(settings, at(7, 30))).toBe(false);
  expect(quietHours(settings, at(12))).toBe(false);
});

test('quiet hours within one day hold only between them', () => {
  const settings = { quietHours: { from: '13:00', to: '14:00' }, mutedUntil: null };
  expect([at(12, 59), at(13), at(13, 59), at(14)].map((t) => quietHours(settings, t))).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

test('a mute holds until its instant; none, or a malformed clock, is never quiet', () => {
  const until = new Date(at(15)).toISOString();
  expect(quietHours({ quietHours: null, mutedUntil: until }, at(14, 59))).toBe(true);
  expect(quietHours({ quietHours: null, mutedUntil: until }, at(15))).toBe(false);
  expect(quietHours({ quietHours: null, mutedUntil: null }, at(3))).toBe(false);
  expect(quietHours({ quietHours: { from: '9', to: '10:00' }, mutedUntil: null }, at(9, 30))).toBe(
    false,
  );
});

test('quiet hours whose `from` equals `to` are never quiet', () => {
  const settings = { quietHours: { from: '09:00', to: '09:00' }, mutedUntil: null };
  expect([at(8, 59), at(9), at(21)].map((t) => quietHours(settings, t))).toEqual([
    false,
    false,
    false,
  ]);
});
