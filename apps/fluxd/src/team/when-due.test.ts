import { expect, test } from 'vitest';

import { type Causes, type Due, whenDue } from './when-due.ts';

const second = 1000;
const minute = 60 * second;
const now = 1_800_000_000_000;

// All in time from now, and none if it is not named.
interface Times {
  readonly first?: number;
  readonly isUrgent?: boolean;
  readonly resting?: readonly number[];
  readonly lastGiven?: number;
  readonly wakes?: readonly number[];
}
const at = (time: number): number => now + time;
const due = ({ first, isUrgent = false, resting = [], lastGiven, wakes = [] }: Times): unknown => {
  const causes: Causes = {
    first: first === undefined ? undefined : at(first),
    isUrgent,
    resting: resting.map((one) => at(one)),
    lastGiven: lastGiven === undefined ? undefined : at(lastGiven),
    wakes: wakes.map((one) => at(one)),
  };
  const next: Due | undefined = whenDue.next(causes, now);
  return next && Math.max(0, next.at - now);
};

// Every so often, the last one so long ago.
const every = (minutes: number, last: number, count = 10): number[] =>
  Array.from({ length: count }, (_, one) => last - one * minutes * minute);

test.each<[string, Times, number | undefined]>([
  ['nothing', {}, undefined],
  ['5 seconds after the first that wakes', { first: 0 }, 5 * second],
  ['and no later start by those that follow', { first: -4 * second }, second],
  ['at once if it waited longer', { first: -minute }, 0],
  ['2 minutes after the last wake', { first: -minute, wakes: [-minute] }, minute],
  ['the last of several', { first: -minute, wakes: [-9 * minute, -minute] }, minute],
  ['5 minutes after 10 in an hour', { first: -minute, wakes: every(5, -minute) }, 4 * minute],
  ['not after 9', { first: -minute, wakes: every(5, -minute, 9) }, minute],
  [
    'a question never waits for the 5',
    { first: -minute, isUrgent: true, wakes: every(5, -minute) },
    minute,
  ],
  [
    'nor any other once the tenth is an hour old',
    { first: -minute, wakes: [...every(5, -3 * minute, 9), -59.9 * minute] },
    0.1 * minute,
  ],
])('due: %s', (_, times, expected) => {
  expect(due(times)).toBe(expected);
});

test.each<[string, Times, number]>([
  ['30 minutes at rest', { resting: [-minute] }, 29 * minute],
  ['by the first of them', { resting: [-minute, -31 * minute] }, 0],
  ['not while a cause waits', { first: 0, resting: [-31 * minute] }, 5 * second],
  ['the manager had something since', { resting: [-90 * minute], lastGiven: -minute }, 29 * minute],
  ['wakes hold it back too', { resting: [-90 * minute], wakes: [-minute] }, minute],
])('at rest: %s', (_, times, expected) => {
  expect(due(times)).toBe(expected);
});

const day = 24 * 60 * minute;

test.each<[string, Times]>([
  ['a wake', { first: -minute, wakes: [day] }],
  ['a report', { first: day }],
  ['the rest', { resting: [day] }],
  ['the last that was given', { resting: [-day], lastGiven: day }],
])('a clock that was put back holds nothing up: %s', (_, times) => {
  expect(due(times)).toBe(0);
});

test('a clock that was put back a little still leaves the pause', () => {
  expect(due({ first: -minute, wakes: [second] })).toBe(2 * minute + second);
});

const rested = (since: number): boolean => whenDue.hasRested(at(since), now);

test('whether a member rested for long enough', () => {
  expect([-29, -30, 0].map((one) => rested(one * minute))).toEqual([false, true, false]);
  expect(rested(day)).toBe(true);
});
