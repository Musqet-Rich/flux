import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { inItsTime } from './in-its-time.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

const minute = 60_000;
const nothingDue = (): number | undefined => undefined;
const broken = (): never => {
  throw new TypeError('bad');
};

const worker = (work: () => number | undefined): ReturnType<typeof inItsTime> & Counts => {
  const counts = { works: 0, troubles: 0 };
  const parts = inItsTime({
    work: () => {
      counts.works += 1;
      return work();
    },
    now: () => vi.getMockedSystemTime()?.getTime() ?? 0,
    trouble: () => {
      counts.troubles += 1;
    },
  });
  return { ...parts, counts };
};
interface Counts {
  counts: { works: number; troubles: number };
}

test('works once for all that ask in one step, and not in the middle of it', () => {
  const { look, counts } = worker(nothingDue);
  look();
  look();
  expect(counts.works).toBe(0);
  vi.advanceTimersByTime(1);
  expect(counts.works).toBe(1);
});

test('works when something is due, and else every minute', () => {
  let due: number | undefined = 5000;
  const { look, counts } = worker(() => due);
  look();
  vi.advanceTimersByTime(4000);
  expect(counts.works).toBe(1);
  due = undefined;
  vi.advanceTimersByTime(1000);
  expect(counts.works).toBe(2);
  vi.advanceTimersByTime(minute);
  expect(counts.works).toBe(3);
});

test('tells of trouble once, and tries again within a minute', () => {
  let what: () => number | undefined = broken;
  const { look, counts } = worker(() => what());
  look();
  vi.advanceTimersByTime(3 * minute);
  expect(counts).toEqual({ works: 4, troubles: 1 });
  what = nothingDue;
  vi.advanceTimersByTime(minute);
  what = broken;
  vi.advanceTimersByTime(minute);
  expect(counts).toEqual({ works: 6, troubles: 2 });
});

test('does nothing more once it is closed', () => {
  const { look, close, counts } = worker(() => 0);
  look();
  close();
  vi.advanceTimersByTime(minute);
  expect(counts.works).toBe(0);
});
