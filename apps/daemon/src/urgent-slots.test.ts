import { expect, test } from 'vitest';

import { urgentSlots } from './urgent-slots.ts';

const minute = 60_000;

test('one slot per session per 10 minutes', () => {
  const clock = { now: 0 };
  const slots = urgentSlots(() => clock.now);
  expect([slots.take('s1'), slots.take('s2')]).toEqual([true, true]);
  clock.now = 10 * minute - 1;
  expect([slots.take('s1'), slots.take('s2')]).toEqual([false, false]);
  clock.now = 10 * minute;
  expect([slots.take('s1'), slots.take('s1')]).toEqual([true, false]);
});

test('slots past the gap are pruned at the next take, whichever session takes it', () => {
  const clock = { now: 0 };
  const slots = urgentSlots(() => clock.now);
  slots.take('s1');
  slots.take('s2');
  expect(slots.held()).toBe(2);
  clock.now = 10 * minute;
  expect(slots.take('s3')).toBe(true);
  expect(slots.held()).toBe(1);
});
