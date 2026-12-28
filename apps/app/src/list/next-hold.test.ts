import { expect, test } from 'vitest';

import { nextHold } from './next-hold.ts';

const none = undefined;

test('keeps how a session stood when it was opened, until another is', () => {
  const hold = nextHold(undefined, 'one', 'needs_you');
  expect(hold).toEqual({ session: 'one', standing: 'needs_you', isReleased: false });
  expect(nextHold(hold, 'one', 'working')).toBe(hold);
  expect(nextHold(hold, 'two', 'working')?.standing).toBe('working');
  expect(nextHold(hold, undefined, 'working')).toBeUndefined();
});

test('takes the first standing there is, as after a reload', () => {
  const hold = nextHold(undefined, 'one', none);
  expect(nextHold(hold, 'one', none)).toBe(hold);
  expect(nextHold(hold, 'one', 'finished')?.standing).toBe('finished');
});

test('stays let go while the same session is open', () => {
  const hold = { session: 'one', standing: 'needs_you', isReleased: true } as const;
  expect(nextHold(hold, 'one', 'settled')).toBe(hold);
});
