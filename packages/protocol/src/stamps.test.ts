import { expect, test } from 'vitest';

import { stamps } from './stamps.ts';

const at = (term: number | undefined, stamp: number, log = 'a', seq = 1) => ({
  term,
  stamp,
  log,
  seq,
});

test('a stamp is the clock, or one more than the highest seen if that is later', () => {
  expect(stamps.next(100, 50)).toBe(100);
  expect(stamps.next(100, 100)).toBe(101);
  expect(stamps.next(100, 500)).toBe(501);
  expect(stamps.next(100, Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
});

test('the higher term is in force, then the higher stamp, then the later log', () => {
  const sorted = [at(undefined, 9), at(1, 1), at(1, 2, 'B'), at(1, 2, 'a'), at(2, 0)];
  expect([...sorted].toReversed().toSorted(stamps.byForce)).toEqual(sorted);
  expect(stamps.byForce(at(undefined, 1), at(0, 1))).toBe(0);
  expect(stamps.byForce(at(0, 1), at(undefined, 1))).toBe(0);
  expect(stamps.byForce(at(1, 1, 'a'), at(1, 1, 'b'))).toBe(-1);
  expect(stamps.byForce(at(1, 1, 'b'), at(1, 1, 'a'))).toBe(1);
});

test('inside a session the number in the log comes last', () => {
  const sorted = [at(1, 2, 'a', 1), at(1, 2, 'a', 2), at(1, 2, 'b', 1)];
  expect([...sorted].toReversed().toSorted(stamps.inSession)).toEqual(sorted);
});
