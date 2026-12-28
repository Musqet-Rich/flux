import { expect, test } from 'vitest';

import { nextFocus } from './next-focus.ts';

// `y`: still there.
const rows = (there: string): { name: number; isConnected: boolean }[] =>
  there.split('').map((one, name) => ({ name, isConnected: one === 'y' }));

test('the next one that is still there takes the focus, or else the last before', () => {
  expect(nextFocus(rows('ynyy'), 1)?.name).toBe(2);
  expect(nextFocus(rows('ynny'), 1)?.name).toBe(3);
  expect(nextFocus(rows('yynn'), 2)?.name).toBe(1);
  expect(nextFocus(rows('n'), 0)).toBeUndefined();
  expect(nextFocus(rows('yy'), -1)?.name).toBe(0);
});
