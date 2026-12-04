import { expect, test } from 'vitest';

import { autoCompactRules } from './auto-compact-rules.ts';

// § 12's trigger arithmetic (ADR 0042), with the default 300k red line unless a test says.

const { fresh, landed, off, ran, trigger, turnEnded } = autoCompactRules;
const red = 300_000;

test('the trigger starts at 100k, and a turn ending above it makes the compaction due', () => {
  expect(trigger(fresh, red)).toBe(100_000);
  expect(turnEnded(fresh, 100_000, red).due).toBe(false);
  expect(turnEnded(fresh, 100_001, red).due).toBe(true);
});

test('after a compaction the trigger is the larger of 100k and its size plus 50k', () => {
  expect(trigger(landed(40_000), red)).toBe(100_000);
  expect(trigger(landed(90_000), red)).toBe(140_000);
});

test('the trigger is capped 20k below the red line in force, even under the 100k floor', () => {
  expect(trigger(landed(240_000), red)).toBe(280_000);
  expect(trigger(fresh, 110_000)).toBe(90_000);
});

test('a compaction landing above the cap less 20k switches auto-compact off until red moves', () => {
  expect(off(landed(260_000), red)).toBe(false);
  expect(off(landed(261_000), red)).toBe(true);
  expect(turnEnded(landed(261_000), 299_000, red).due).toBe(false);
  expect(off(landed(261_000), 330_000)).toBe(false);
});

test('a failure clears the due flag and retries only after 50k of growth, uncapped', () => {
  const due = turnEnded(fresh, 290_000, red);
  const { next, outcome } = ran(due, 'failed', 290_000);
  expect(outcome).toBe('failed');
  expect(next).toMatchObject({ due: false, uncapped: true });
  expect(trigger(next, red)).toBe(340_000);
  expect(turnEnded(next, 320_000, red).due).toBe(false);
});

test('errored attempts leave it due, and the third in a row is a failure', () => {
  const first = ran(turnEnded(fresh, 150_000, red), 'errored', 150_000);
  const second = ran(first.next, 'errored', 150_000);
  const third = ran(second.next, 'errored', 150_000);
  expect([first.outcome, second.outcome, third.outcome]).toEqual(['errored', 'errored', 'failed']);
  expect(second.next).toMatchObject({ due: true, errors: 2 });
  expect(third.next).toMatchObject({ due: false, errors: 0, trigger: 200_000 });
});

test('a success clears the due flag and the errored count', () => {
  const s = { ...turnEnded(fresh, 150_000, red), errors: 2 };
  expect(ran(s, 'succeeded', 150_000)).toEqual({
    next: { ...s, due: false, errors: 0 },
    outcome: 'succeeded',
  });
});
