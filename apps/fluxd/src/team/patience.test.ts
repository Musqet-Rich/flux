import { expect, test } from 'vitest';

import { Patience, type Waiting } from './patience.ts';

const step = 5000;
const minute = 60_000;
const idle: Waiting = { cause: 'one', turn: undefined };
const busy: Waiting = { cause: 'one', turn: 'turn-1' };

// Beats as fluxd does, for so long, and says after how much of it the manager was found stuck.
const world = () => {
  const patience = new Patience();
  let now = 1_800_000_000_000;
  let stands = idle;
  const during = (minutes: number, one: Waiting): number | undefined => {
    stands = one;
    const steps = Array.from({ length: (minutes * minute) / step }, (_, at) => (at + 1) * step);
    const found = steps
      .map((at) => patience.beat(new Map([['m', one]]), now + at).length > 0)
      .indexOf(true);
    now += minutes * minute;
    const at = steps[found];
    return at === undefined ? undefined : at / minute;
  };
  const sleep = (minutes: number): void => {
    now += minutes * minute;
  };
  patience.beat(new Map([['m', idle]]), now);
  return {
    patience,
    during,
    sleep,
    stuck: () => patience.stuckSince('m', () => stands) !== undefined,
  };
};

test('a manager is stuck once something waited for 30 minutes, and that is said once', () => {
  const { during, stuck } = world();
  expect([during(29.75, idle), stuck()]).toEqual([undefined, false]);
  expect([during(1, idle), stuck()]).toEqual([0.25, true]);
  expect([during(60, idle), stuck()]).toEqual([undefined, true]);
});

test('nothing waits, so nobody is stuck', () => {
  const { during, stuck } = world();
  expect([during(300, { cause: undefined, turn: undefined }), stuck()]).toEqual([undefined, false]);
});

test('the time in a turn does not count, but a turn of 2 hours does', () => {
  const { during, stuck } = world();
  expect(during(20, idle)).toBeUndefined();
  expect(during(119.75, busy)).toBeUndefined();
  expect(during(9.75, idle)).toBeUndefined();
  expect(during(1, idle)).toBe(0.25);
  // It works again.
  expect([during(1, { ...busy, turn: 'turn-2' }), stuck()]).toEqual([undefined, false]);
  const long = world();
  long.during(1, busy);
  expect(long.during(118, busy)).toBeUndefined();
  expect(long.during(2, busy)).toBeCloseTo(1 + step / minute);
});

test('what came late in a long turn has its own 30 minutes', () => {
  const { during } = world();
  expect(during(150, { cause: undefined, turn: 'turn-1' })).toBeUndefined();
  expect(during(29, busy)).toBeUndefined();
  expect(during(2, busy)).toBeCloseTo(1 + step / minute);
});

test('once the oldest was given, the next one has the whole time', () => {
  const { during, stuck } = world();
  during(40, idle);
  expect([during(29, { ...idle, cause: 'two' }), stuck()]).toEqual([undefined, false]);
  expect(during(2, { ...idle, cause: 'two' })).toBeCloseTo(1 + step / minute);
});

test('a sleep of 8 hours counts for nothing, and what was waited before it is kept', () => {
  const { patience, during, sleep, stuck } = world();
  during(20, idle);
  sleep(480);
  patience.started();
  expect([during(9.75, idle), stuck()]).toEqual([undefined, false]);
  expect(during(1, idle)).toBeCloseTo(0.25 + step / minute);
});

test('nobody is found stuck in the first 5 minutes after a sleep', () => {
  const { patience, during, sleep } = world();
  during(29, idle);
  sleep(480);
  patience.started();
  expect(during(5, idle)).toBeUndefined();
  expect(during(1, idle)).toBe(step / minute);
});

test('one that was stuck before a sleep still is after it, and that is not said again', () => {
  const { patience, during, sleep, stuck } = world();
  during(40, idle);
  sleep(480);
  patience.started();
  expect([during(1, idle), stuck()]).toEqual([undefined, true]);
});

test('a clock that jumps adds a minute at the most, and one put back nothing', () => {
  const { during, sleep, stuck } = world();
  during(20, idle);
  sleep(480);
  expect([during(8, idle), stuck()]).toEqual([undefined, false]);
  sleep(-600);
  expect([during(0.5, idle), stuck()]).toEqual([undefined, false]);
});

test('one that leads nobody any more is forgotten', () => {
  const { patience, during, stuck } = world();
  during(40, idle);
  patience.beat(new Map(), 0);
  expect(stuck()).toBe(false);
});

test('one that stands otherwise since the last beat is not stuck any more', () => {
  const { patience, during } = world();
  during(40, idle);
  expect(patience.stuckSince('m', () => idle)).toBeGreaterThan(0);
  expect(patience.stuckSince('m', () => busy)).toBeUndefined();
  expect(patience.stuckSince('m', () => ({ ...idle, cause: 'two' }))).toBeUndefined();
});

test('one that was stuck and then had a turn has the whole time again', () => {
  const { during, stuck } = world();
  during(40, idle);
  during(1, busy);
  expect([during(29.75, idle), stuck()]).toEqual([undefined, false]);
  expect(during(1, idle)).toBeDefined();
});
