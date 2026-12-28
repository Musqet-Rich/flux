import { expect, test } from 'vitest';

import { guards } from './guards.ts';

const passes = (guard: (value: unknown) => boolean, values: unknown[]): boolean[] =>
  values.map((value) => guard(value));

test('a record is an object that is neither null nor a list', () => {
  expect(passes(guards.isRecord, [{}, { a: 1 }, null, [], 'x', undefined])).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
  ]);
});

test('the plain types', () => {
  expect(passes(guards.isBoolean, [true, false, 0, null])).toEqual([true, true, false, false]);
  expect(passes(guards.isString, ['', 'a', 1])).toEqual([true, true, false]);
  expect(passes(guards.isNumber, [0.5, Infinity, NaN, '1'])).toEqual([true, false, false, false]);
});

test('a whole number is exact and inside its bounds', () => {
  expect(passes(guards.isWhole(1), [1, 0, 1.5, 2 ** 53 - 1, 2 ** 53, '1'])).toEqual([
    true,
    false,
    false,
    true,
    false,
    false,
  ]);
  expect(passes(guards.isWhole(0, 5), [5, 6])).toEqual([true, false]);
});

test('text has something in it and an end', () => {
  expect(passes(guards.isText(3), ['abc', 'abcd', '', 5])).toEqual([true, false, false, false]);
  expect(passes(guards.isMatch(/^a+$/u), ['aa', 'b', 5])).toEqual([true, false, false]);
});

test('choices', () => {
  expect(passes(guards.isOneOf(['on', true]), ['on', true, 'off', false])).toEqual([
    true,
    true,
    false,
    false,
  ]);
  expect(passes(guards.isEither(guards.isBoolean, guards.isString), [true, 'a', 1])).toEqual([
    true,
    true,
    false,
  ]);
});

test('a list holds only what its guard lets in, and no more than its limit', () => {
  const guard = guards.isList(guards.isBoolean, 2);
  expect(passes(guard, [[], [true, false], [true, 1], [true, true, true], {}])).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

test('a missing field passes as optional, and null only where it can mean none', () => {
  expect(passes(guards.isOptional(guards.isString), [undefined, 'a', null, 1])).toEqual([
    true,
    true,
    false,
    false,
  ]);
  expect(passes(guards.isMaybe(guards.isString), [undefined, 'a', null, 1])).toEqual([
    true,
    true,
    true,
    false,
  ]);
});

test('a shape checks its own fields and leaves the others alone', () => {
  const guard = guards.isShape<{ a: string; b?: number | undefined }>({
    a: guards.isString,
    b: guards.isOptional(guards.isNumber),
  });
  const value = { a: 'x', later: { deep: 1 } };
  expect(guard(value)).toBe(true);
  expect(value).toEqual({ a: 'x', later: { deep: 1 } });
  expect(passes(guard, [{ a: 'x', b: 2 }, { a: 'x', b: '2' }, {}, null])).toEqual([
    true,
    false,
    false,
    false,
  ]);
});
