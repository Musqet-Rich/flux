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

test('nobody is given up when that cannot bring what waits under the ceiling', () => {
  const given: Waiter[] = [];
  const backlog = new Backlog({ waitingPerAddress: 10, waitingInRelay: 10 });
  const [stuck, small, stranger] = [waiter('a', given), waiter('a', given), waiter('b', given)];
  backlog.add(small, 2);
  backlog.add(stranger, 2);
  backlog.add(stranger, 1);
  // Its `giveUp` frees nothing here. It is asked once, and nobody else has to go in vain.
  backlog.add(stuck, 30);
  backlog.add(stuck, 1);
  backlog.hold(stuck, 1);
  expect(given).toEqual([stuck]);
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
