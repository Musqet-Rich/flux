import { expect, test } from 'vitest';

import { turns } from './turns.ts';

const { inOrder, joined, toBack, toFront } = turns;

test('whoever was called goes to the back, and whoever is new goes behind it', () => {
  const called = toBack(['a', 'b', 'c'], 'a');
  expect(called).toEqual(['b', 'c', 'a']);
  expect(joined(called, ['c', 'd', 'a', 'e'])).toEqual(['b', 'c', 'a', 'd', 'e']);
});

test('one that work can go to is first, once', () => {
  expect(toFront(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  expect(toFront(['a'], 'a')).toEqual(['a']);
  expect(toFront([], 'a')).toEqual(['a']);
});

test('boxes come in that order, and one that is not in it comes last', () => {
  const boxes = ['x', 'a', 'b'].map((id) => ({ id }));
  expect(inOrder(['b', 'gone', 'a'], boxes).map(({ id }) => id)).toEqual(['b', 'a', 'x']);
});
