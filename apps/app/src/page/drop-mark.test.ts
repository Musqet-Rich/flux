import { expect, test } from 'vitest';

import { dropMark } from './drop-mark.ts';
import { placeOfMark } from './place-of-mark.ts';

const rows = ['a', 'b', 'c'].map((session, at) => ({ session, middle: at * 10 }));

test('marks the nearest gap among the others', () => {
  expect(dropMark('a', rows, -50)).toEqual({ session: 'a', beside: 'b', side: 'before' });
  expect(dropMark('a', rows, 15)).toEqual({ session: 'a', beside: 'c', side: 'before' });
  expect(dropMark('a', rows, 99)).toEqual({ session: 'a', beside: 'c', side: 'after' });
  expect(dropMark('a', rows.slice(0, 1), 0)).toBeUndefined();
});

test('the place is counted without the row itself, by who is there now', () => {
  const before = { session: 'a', beside: 'c', side: 'before' } as const;
  const after = { ...before, side: 'after' } as const;
  expect(placeOfMark(before, ['a', 'b', 'c'])).toBe(1);
  expect(placeOfMark(after, ['a', 'b', 'c'])).toBe(2);
  // A new one came in above.
  expect(placeOfMark(before, ['new', 'a', 'b', 'c'])).toBe(2);
  expect(placeOfMark(before, ['a', 'b'])).toBeUndefined();
  expect(placeOfMark(before, ['b', 'c'])).toBeUndefined();
});
