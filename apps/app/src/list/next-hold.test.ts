import { expect, test } from 'vitest';

import type { HeldPlace, Hold } from './next-hold.ts';
import { nextHold } from './next-hold.ts';

const asks: HeldPlace = { standing: 'needs_you', since: 3 };
const done: HeldPlace = { standing: 'finished', since: 4 };
const works: HeldPlace = { standing: 'working', since: 2 };
const later: HeldPlace = { standing: 'waiting', since: 9 };
const put: HeldPlace = { standing: 'snoozed', since: 5 };

const still = { isFree: false, isBusy: false };
const busy = { isFree: false, isBusy: true };
const free = { isFree: true, isBusy: false };

// Where its row was after each of these, one after the other.
const through = (places: readonly HeldPlace[], first?: Hold): (HeldPlace | undefined)[] => {
  let hold = first;
  return places.map((place) => {
    hold = nextHold(hold, 'one', place, still);
    return hold?.shown;
  });
};

test('one that does not need you keeps the place it was opened in', () => {
  expect(through([works, later, put])).toEqual([works, works, works]);
});

test('one that comes to need you goes there, stays where it came in, and then goes back', () => {
  expect(through([works, asks, done, later, done, put])).toEqual([
    works,
    asks,
    asks,
    works,
    done,
    works,
  ]);
});

test('one that was opened in Needs you goes where it belongs once it is answered, and stays', () => {
  expect(through([asks, done, works, later, asks, later])).toEqual([
    asks,
    asks,
    works,
    works,
    asks,
    works,
  ]);
});

test.each(['settled', 'snoozed'] as const)(
  'one that was %s when it was opened does not go back there once it has needed you',
  (standing) => {
    const away: HeldPlace = { standing, since: 1 };
    expect(through([away, works, asks, works, later])).toEqual([away, away, asks, works, works]);
  },
);

test('waits with every move while the operator is busy in the list, and then makes it', () => {
  const first = nextHold(undefined, 'one', works, still);
  const waits = nextHold(first, 'one', asks, busy);
  expect(waits).toBe(first);
  const moved = nextHold(waits, 'one', asks, still);
  expect(moved?.shown).toEqual(asks);
  expect(nextHold(moved, 'one', later, busy)).toBe(moved);
  expect(nextHold(moved, 'one', later, still)?.shown).toEqual(works);
});

test('without a chat beside the list it is where it belongs, but waits while the operator is busy', () => {
  const first = nextHold(undefined, 'one', works, free);
  expect(nextHold(first, 'one', later, free)?.shown).toEqual(later);
  expect(nextHold(first, 'one', asks, { isFree: true, isBusy: true })).toBe(first);
  // The place it has as its chat comes on screen is its usual one.
  const moved = nextHold(first, 'one', later, free);
  const opened = nextHold(moved, 'one', later, still);
  expect(nextHold(opened, 'one', works, still)?.shown).toEqual(later);
});

test('one that the operator has put somewhere goes there, and from then on where it belongs', () => {
  const first: Hold = { session: 'one', usual: works, shown: works, isReleased: true };
  expect(through([put, asks, later], first)).toEqual([put, asks, later]);
});

test('takes the first place there is, as after a reload, also while the operator is busy', () => {
  const hold = nextHold(undefined, 'one', undefined, still);
  expect(nextHold(hold, 'one', undefined, still)).toBe(hold);
  expect(nextHold(hold, 'one', works, busy)?.shown).toEqual(works);
});

test('another one that is opened begins anew, and the same object stays while nothing changes', () => {
  const hold = nextHold(undefined, 'one', works, still);
  expect(nextHold(hold, 'one', { ...works }, still)).toBe(hold);
  expect(nextHold(hold, 'two', later, still)?.shown).toEqual(later);
  expect(nextHold(hold, undefined, later, still)).toBeUndefined();
});
