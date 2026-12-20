import { expect, test } from 'vitest';

import { meterClock } from '../../test/meter-clock.ts';
import type { Reading } from './meter-signals.ts';
import { sampler } from './sampler.ts';

const start = () => {
  const clock = meterClock();
  const readings: Reading[] = [];
  const stop = sampler.create(clock.deps, (r) => {
    readings.push(r);
  });
  return { clock, readings, stop };
};

test('a calm page reads no lag, its counts and the frame rate over the window', () => {
  const { clock, readings } = start();
  clock.page.domNodes = 1234;
  clock.page.messages = 12;
  clock.page.frames = 10;
  clock.advance(sampler.windowMs);
  expect(readings).toEqual([{ lagMs: 0, domNodes: 1234, eventsPerSecond: 5, messages: 12 }]);
  clock.page.frames = 14;
  clock.advance(sampler.windowMs);
  expect(readings[1]?.eventsPerSecond).toBe(2);
});

test('a late tick is lag, and the window keeps its worst', () => {
  const { clock, readings } = start();
  clock.advance(sampler.tickMs);
  clock.late(180);
  clock.advance(sampler.tickMs + 180);
  clock.late(40);
  clock.advance(sampler.windowMs);
  expect(readings[0]?.lagMs).toBe(180);
});

test('a hidden page takes no lag samples, nor does its first tick back', () => {
  const { clock, readings } = start();
  clock.page.visible = false;
  clock.late(5000);
  clock.advance(sampler.windowMs + 5000);
  expect(readings).toHaveLength(1);
  expect(readings[0]).not.toHaveProperty('lagMs');
  clock.page.visible = true;
  clock.late(900);
  clock.advance(sampler.tickMs + 900);
  clock.advance(sampler.windowMs * 2);
  // The window the page came back in measured nothing; the next one is visible throughout.
  expect(readings.map((r) => r.lagMs)).toEqual([undefined, undefined, 0, 0]);
});

test('a tick far behind, as after the device slept with the page visible, measures nothing', () => {
  const { clock, readings } = start();
  clock.late(300_000);
  clock.advance(sampler.tickMs + 300_000);
  expect(readings[0]).not.toHaveProperty('lagMs');
  clock.advance(sampler.windowMs);
  expect(readings[1]?.lagMs).toBe(0);
});

test('the heap shows in MB where the browser has it, and is absent where it has not', () => {
  const { clock, readings } = start();
  clock.advance(sampler.windowMs);
  expect(readings[0]).not.toHaveProperty('heapMb');
  Object.assign(clock.page, { heapBytes: 64 * 1024 * 1024 });
  clock.advance(sampler.windowMs);
  expect(readings[1]?.heapMb).toBe(64);
});

test('stopping clears its timer', () => {
  const { clock, stop } = start();
  expect(clock.timers()).toBe(1);
  stop();
  expect(clock.timers()).toBe(0);
});
