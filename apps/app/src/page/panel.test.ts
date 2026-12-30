import { expect, test, vi } from 'vitest';

import { panel } from './panel.ts';

test.each([
  [null, { isOpen: true, isBig: false }],
  ['closed small', { isOpen: false, isBig: false }],
  ['open big', { isOpen: true, isBig: true }],
  ['of a later version', { isOpen: true, isBig: false }],
])('starts as this device had it: %j', (kept, state) => {
  expect(panel({ now: () => kept, set: vi.fn<() => void>() }).now()).toMatchObject(state);
});

test('a device keeps whether it is open and how wide, and not what is open in it', () => {
  let kept: string | null = null;
  const text = {
    now: () => kept,
    set: (next: string): void => {
      kept = next;
    },
  };
  const first = panel(text);
  first.change({ isBig: true, folds: ['Session'], tab: 'overview' });
  first.change({ isOpen: false });
  const wide = { isOpen: false, isBig: true };
  const file = { session: 'one', tab: 'changes', path: 'a.ts' };
  first.change({ file, isFileShut: false });
  expect(first.now()).toEqual({
    ...wide,
    tab: 'overview',
    folds: ['Session'],
    file,
    isFileShut: false,
  });
  const empty = { tab: undefined, folds: [], file: undefined, isFileShut: true };
  expect(panel(text).now()).toEqual({ ...wide, ...empty });
});
