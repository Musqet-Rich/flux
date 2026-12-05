import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { effectScope } from 'vue';

import { useToday } from './useToday.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

test('the day turns just after local midnight, with one timer shared by every user', () => {
  const a = effectScope();
  const b = effectScope();
  const today = a.run(() => useToday());
  b.run(() => useToday());
  expect(today?.value.getDate()).toBe(5);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(60_000);
  expect(today?.value.getDate()).toBe(5);
  vi.advanceTimersByTime(1_000);
  expect(today?.value.getDate()).toBe(6);
  // It re-arms for the next midnight.
  expect(vi.getTimerCount()).toBe(1);
  a.stop();
  expect(vi.getTimerCount()).toBe(1);
  b.stop();
  expect(vi.getTimerCount()).toBe(0);
});

test('coming back into view or focus re-reads the clock, as a phone freezes timers asleep', () => {
  const scope = effectScope();
  const today = scope.run(() => useToday());
  // The phone slept through midnight: the clock moved, the timer did not.
  vi.setSystemTime(new Date(2026, 11, 6, 8, 0));
  expect(today?.value.getDate()).toBe(5);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(today?.value.getDate()).toBe(6);
  vi.setSystemTime(new Date(2026, 11, 7, 8, 0));
  window.dispatchEvent(new Event('focus'));
  expect(today?.value.getDate()).toBe(7);
  // Still one timer, re-armed for the next midnight.
  expect(vi.getTimerCount()).toBe(1);
  scope.stop();
  // Once the last user goes, neither event touches the clock.
  vi.setSystemTime(new Date(2026, 11, 8, 8, 0));
  window.dispatchEvent(new Event('focus'));
  expect(today?.value.getDate()).toBe(7);
});

test('a first user after a quiet spell starts from the time now', () => {
  vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
  const scope = effectScope();
  const today = scope.run(() => useToday());
  expect(today?.value.getDate()).toBe(9);
  scope.stop();
});
