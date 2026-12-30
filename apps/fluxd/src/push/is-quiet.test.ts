import { expect, test } from 'vitest';

import { isQuiet } from './is-quiet.ts';

const night = { from: '22:00', to: '07:00', zone: 'Europe/Berlin' };
const at = (iso: string): number => Date.parse(iso);

test.each([
  ['2026-01-15T20:59:59Z', false],
  ['2026-01-15T21:00:00Z', true],
  ['2026-01-15T23:30:00Z', true],
  ['2026-01-16T05:59:59Z', true],
  ['2026-01-16T06:00:00Z', false],
  // Summer time begins in the night to the 29th of March, so it is over an hour earlier.
  ['2026-03-28T21:00:00Z', true],
  ['2026-03-29T04:59:59Z', true],
  ['2026-03-29T05:00:00Z', false],
  // It ends in the night to the 25th of October.
  ['2026-10-24T20:00:00Z', true],
  ['2026-10-25T05:59:59Z', true],
  ['2026-10-25T06:00:00Z', false],
])('over midnight, by the clock on the wall there: %s', (now, quiet) => {
  expect(isQuiet({ quiet: night }, at(now))).toBe(quiet);
});

test('within one day', () => {
  const quiet = { from: '09:00', to: '17:30', zone: 'Asia/Kolkata' };
  expect(isQuiet({ quiet }, at('2026-01-15T03:29:00Z'))).toBe(false);
  expect(isQuiet({ quiet }, at('2026-01-15T03:30:00Z'))).toBe(true);
  expect(isQuiet({ quiet }, at('2026-01-15T12:00:00Z'))).toBe(false);
});

test('never from a time to the same time, nor in a zone that nobody knows', () => {
  const now = at('2026-01-15T22:00:00Z');
  expect(isQuiet({ quiet: { from: '22:00', to: '22:00', zone: 'UTC' } }, now)).toBe(false);
  expect(isQuiet({ quiet: { ...night, zone: 'Nowhere/None' } }, now)).toBe(false);
});

test('while it is muted, and no longer', () => {
  const now = at('2026-01-15T12:00:00Z');
  expect(isQuiet({ 'muted-until': now + 1 }, now)).toBe(true);
  expect(isQuiet({ 'muted-until': now }, now)).toBe(false);
  expect(isQuiet({ 'muted-until': null, quiet: null }, now)).toBe(false);
});
