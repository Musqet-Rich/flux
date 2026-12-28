import { expect, test } from 'vitest';

import type { Waiter } from './backlog.ts';
import { Backlog } from './backlog.ts';

const waiter = (address: string, given: Waiter[]): Waiter => {
  const one: Waiter = {
    address,
    waiting: 0,
    giveUp: () => {
      given.push(one);
    },
  };
  return one;
};

test('one that still has something waiting after it was given up is not given up again', () => {
  const given: Waiter[] = [];
  const backlog = new Backlog({ waitingPerAddress: 10, waitingInRelay: 10 });
  const [large, small] = [waiter('a', given), waiter('a', given)];
  backlog.add(small, 20);
  backlog.add(large, 30);
  // `giveUp` frees nothing here, as with a message that has partly left.
  backlog.hold('a');
  expect(given).toEqual([large, small]);
});

test('it knows nobody for whom nothing waits', () => {
  const backlog = new Backlog({ waitingPerAddress: 10, waitingInRelay: 10 });
  const [one, two] = [waiter('a', []), waiter('a', [])];
  backlog.add(one, 5);
  backlog.add(two, 5);
  backlog.add(one, 1);
  expect(backlog.size).toEqual({ addresses: 1, waiters: 2 });
  backlog.remove(one, 5);
  expect(backlog.size).toEqual({ addresses: 1, waiters: 2 });
  backlog.remove(one, 1);
  expect(backlog.size).toEqual({ addresses: 1, waiters: 1 });
  backlog.remove(two, 5);
  expect(backlog.size).toEqual({ addresses: 0, waiters: 0 });
  expect(backlog.total).toBe(0);
});
