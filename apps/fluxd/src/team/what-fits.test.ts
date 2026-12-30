import { expect, test } from 'vitest';

import { whatFits } from './what-fits.ts';

// In the text of a report: `!` needs somebody, and `+` is a cause.
const fits = (reports: readonly string[], orders: readonly string[] = []): unknown[] => {
  const all = whatFits({
    reports,
    orders,
    needsSomebody: (one) => one.startsWith('!'),
    isCause: (one) => /^[!+]/u.test(one),
    orderText: (one) => one,
    reportText: (one) => one,
  });
  return [all.orders.map(({ of }) => of), all.reports.map(({ of }) => of), all.more];
};
const many = (count: number, mark = ''): string[] =>
  Array.from({ length: count }, (_, one) => `${mark}${String(one)}`);
const long = (mark: string): string => mark.padEnd(15_000, 'x');

test('those that need somebody go first, each kind by time', () => {
  expect(fits(['a', '!b', 'c', '!d'], ['o'])).toEqual([
    ['o'],
    ['!b', '!d', 'a', 'c'],
    { orders: 0, reports: 0 },
  ]);
});

test('of the others the 21st waits, and all that need somebody are there', () => {
  const [others, needs] = [many(21), many(30, '!')];
  expect(fits([...others, ...needs])).toEqual([
    [],
    [...needs, ...others.slice(0, 20)],
    { orders: 0, reports: 1 },
  ]);
});

test('what a manager is woken for goes before 20 older ones that only inform', () => {
  const informs = many(20);
  expect(fits([...informs, '+done', '!asks'])).toEqual([
    [],
    ['!asks', '+done', ...informs.slice(0, 19)],
    { orders: 0, reports: 1 },
  ]);
});

test('the 21st order waits as well', () => {
  expect(fits([], many(21))).toEqual([many(20), [], { orders: 1, reports: 0 }]);
});

test('one that is too long for any wake goes alone, and keeps nothing back for ever', () => {
  const [huge, order] = ['!a'.padEnd(41_000, 'x'), 'o'];
  expect(fits(['!b', huge, '!c'])).toEqual([[], ['!b'], { orders: 0, reports: 2 }]);
  expect(fits([huge, '!c', 'd'])).toEqual([[], [huge], { orders: 0, reports: 2 }]);
  expect(fits([huge], [order])).toEqual([[order], [], { orders: 0, reports: 1 }]);
});

test('one that has no room waits whole, and nothing goes before it', () => {
  const needs = [long('!a'), long('!b'), long('!c'), '!d'];
  expect(fits(['short', ...needs])).toEqual([[], needs.slice(0, 2), { orders: 0, reports: 3 }]);
});
