import { expect, test } from 'vitest';

import { nextHold } from './next-hold.ts';

const none = undefined;
const asks = { standing: 'needs_you', since: 1 } as const;
const works = { standing: 'working', since: 2 } as const;

test('keeps where a session was when it was opened, until another is', () => {
  const hold = nextHold(undefined, 'one', asks);
  expect(hold).toEqual({ session: 'one', place: asks, isReleased: false });
  expect(nextHold(hold, 'one', works)).toBe(hold);
  expect(nextHold(hold, 'two', works)?.place).toBe(works);
  expect(nextHold(hold, undefined, works)).toBeUndefined();
});

test('takes the first place there is, as after a reload', () => {
  const hold = nextHold(undefined, 'one', none);
  expect(nextHold(hold, 'one', none)).toBe(hold);
  expect(nextHold(hold, 'one', works)?.place).toBe(works);
});

test('stays let go while the same session is open', () => {
  const hold = { session: 'one', place: asks, isReleased: true } as const;
  expect(nextHold(hold, 'one', works)).toBe(hold);
});
