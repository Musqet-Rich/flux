import { expect, test } from 'vitest';

import { noon } from '../../test/made-row.ts';
import { snoozeTimes } from './snooze-times.ts';
import { timeAgo } from './time-ago.ts';
import { whenText } from './when-text.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

const ago = (time: number): string => timeAgo(noon - time, noon);

test('says how long ago in the largest unit that fits', () => {
  expect(ago(-5 * minute)).toBe('now');
  expect(ago(minute - 1)).toBe('now');
  expect(ago(minute)).toBe('1m');
  expect(ago(60 * minute)).toBe('1h');
  expect(ago(day)).toBe('1d');
  expect(ago(40 * day)).toBe('40d');
});

const at = (date: number, month = 11): string =>
  whenText(new Date(2026, month, date, 9, 5).getTime(), noon);

// Noon is on a Monday.
test('says when, as somebody would', () => {
  expect(whenText(new Date(2026, 11, 28, 23, 59).getTime(), noon)).toBe('at 23:59');
  expect(at(29)).toBe('tomorrow at 09:05');
  expect(at(31)).toBe('on Thursday at 09:05');
  expect(at(4, 12)).toBe('on 4 January at 09:05');
});

const texts = (now: number): string[] =>
  snoozeTimes(now).map(({ until }) => new Date(until).toString().slice(0, 21));

test('offers an hour, tomorrow and the next Monday, at nine by the calendar', () => {
  expect(texts(noon)).toEqual([
    'Mon Dec 28 2026 13:00',
    'Tue Dec 29 2026 09:00',
    'Mon Jan 04 2027 09:00',
  ]);
  expect(texts(new Date(2026, 11, 27, 12).getTime())[2]).toBe('Mon Dec 28 2026 09:00');
});
