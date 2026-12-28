import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { boxClock } from './box-clock.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

test('goes by the box, also when the line is gone, and moves on by itself', () => {
  const seam = new HandSeam();
  const clock = boxClock(new Connection(seam, { version: '3.0.0' }));
  let told = 0;
  const stop = clock.watch(() => {
    told += 1;
  });
  seam.line.hello({ clock: noon + 9000 });
  expect([clock.now(), clock.ahead()]).toEqual([noon + 9000, 9000]);
  seam.line.events.closed();
  expect(clock.ahead()).toBe(9000);
  const before = told;
  // The same until it says that it has changed, as React asks.
  vi.advanceTimersByTime(29_000);
  expect([clock.now(), told]).toEqual([noon + 9000, before]);
  vi.advanceTimersByTime(1000);
  expect(clock.now()).toBe(noon + 39_000);
  expect(told).toBe(before + 1);
  stop();
  vi.advanceTimersByTime(90_000);
  expect(clock.now()).toBe(noon + 39_000);
});
