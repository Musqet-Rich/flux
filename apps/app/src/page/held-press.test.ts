import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HeldPress } from './held-press.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const at = (clientX: number, clientY = 0): { clientX: number; clientY: number } => ({
  clientX,
  clientY,
});
const byFinger = { detail: 1 };

test('counts when it is let go after half a second, and its click does nothing more', () => {
  const press = new HeldPress();
  press.down(at(0));
  vi.advanceTimersByTime(499);
  expect(press.isLong.now()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(press.isLong.now()).toBe(true);
  expect(press.up()).toBe(true);
  expect(press.isLong.now()).toBe(false);
  expect(press.isItsClick(byFinger)).toBe(true);
  // One from the keyboard is never taken for it.
  expect(press.isItsClick({ detail: 0 })).toBe(false);
});

test('a short press is an ordinary click', () => {
  const press = new HeldPress();
  press.down(at(0));
  vi.advanceTimersByTime(300);
  expect(press.up()).toBe(false);
  expect(press.isItsClick(byFinger)).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(press.isLong.now()).toBe(false);
});

test('a finger that shakes still holds, and one that moves on does not', () => {
  const press = new HeldPress();
  press.down(at(0));
  press.move(at(8, 8));
  vi.advanceTimersByTime(500);
  expect(press.isLong.now()).toBe(true);
  press.up();
  press.down(at(0));
  press.move(at(0, 20));
  vi.advanceTimersByTime(1000);
  expect(press.isLong.now()).toBe(false);
});

test('one that was long and is moved away sends nothing, neither way', () => {
  const press = new HeldPress();
  press.down(at(0));
  vi.advanceTimersByTime(500);
  press.move(at(0, -100));
  expect(press.up()).toBe(false);
  expect(press.isItsClick(byFinger)).toBe(true);
  // The next one is a press of its own.
  press.down(at(0));
  press.up();
  expect(press.isItsClick(byFinger)).toBe(false);
});
