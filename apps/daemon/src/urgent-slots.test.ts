import { expect, test } from 'vitest';

import { urgentSlots } from './urgent-slots.ts';

const minute = 60_000;

const takes = (slots: ReturnType<typeof urgentSlots>, ...sessions: string[]): boolean[] =>
  sessions.map((session) => slots.take(session) !== null);

test('one slot per session per 10 minutes', () => {
  const clock = { now: 0 };
  const slots = urgentSlots(() => clock.now, 10 * minute);
  expect(takes(slots, 's1', 's2')).toEqual([true, true]);
  clock.now = 10 * minute - 1;
  expect(takes(slots, 's1', 's2')).toEqual([false, false]);
  clock.now = 10 * minute;
  expect(takes(slots, 's1', 's1')).toEqual([true, false]);
});

test('slots past the gap are pruned at the next take, whichever session takes it', () => {
  const clock = { now: 0 };
  const slots = urgentSlots(() => clock.now, 10 * minute);
  slots.take('s1');
  slots.take('s2');
  expect(slots.held()).toBe(2);
  clock.now = 10 * minute;
  expect(takes(slots, 's3')).toEqual([true]);
  expect(slots.held()).toBe(1);
});

test('a slot given back is free again; an old give-back frees no later slot', () => {
  const clock = { now: 0 };
  const slots = urgentSlots(() => clock.now, 10 * minute);
  const back = slots.take('s1');
  back?.();
  clock.now = minute;
  expect(takes(slots, 's1')).toEqual([true]);
  back?.();
  expect(takes(slots, 's1')).toEqual([false]);
});
