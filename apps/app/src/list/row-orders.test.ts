import type { Requests, SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { idOf, madeRow } from '../../test/made-row.ts';
import type { RowOrders } from './row-orders.ts';
import { rowOrders } from './row-orders.ts';
import { withPut } from './with-put.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type Change = Requests['value.set']['params'];

interface Asked {
  change: Change;
  // The stamp the box gives it, or none if it refuses.
  answer: (stamp?: number) => Promise<void>;
}

const start = (stamps: Record<string, number> = {}): { asked: Asked[]; orders: RowOrders } => {
  const asked: Asked[] = [];
  const orders = rowOrders(
    (change) =>
      new Promise((resolve) => {
        const answer = async (stamp?: number): Promise<void> => {
          resolve(stamp);
          await settled();
        };
        asked.push({ change, answer });
      }),
    (session) => stamps[session],
  );
  return { asked, orders };
};
const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};
const placed = (...keys: (readonly [string, number])[]): { row: SessionRow; key: number }[] =>
  keys.map(([name, key]) => ({ row: madeRow(name), key }));
const orderOf = (orders: RowOrders, row: SessionRow): unknown =>
  withPut([row], orders.put.now())[0]?.order;
const written = ({ change }: Asked): unknown[] => [
  change.kind === 'session.mark' ? [change.session, change.body, change.stamp] : [],
];

test('one move is one change, with the stamp in force, and shows at once', async () => {
  const { asked, orders } = start({ [idOf('c')]: 4 });
  orders.move(placed(['a', 10], ['b', 20], ['c', 30]), idOf('c'), 1);
  expect(orderOf(orders, madeRow('c'))).toBe(15);
  await settled();
  expect(asked.map((one) => written(one))).toEqual([
    [[idOf('c'), { name: 'order', value: 15 }, 4]],
  ]);
});

test('stays there until the row itself says so, and goes back if the box refuses', async () => {
  const { asked, orders } = start();
  const all = placed(['a', 10], ['b', 20]);
  orders.move(all, idOf('b'), 0);
  await settled();
  await asked[0]?.answer(50);
  // The row that is there is still the old one.
  expect(orderOf(orders, madeRow('b', { order: 3, stamps: { order: 7 } }))).toBe(-990);
  // This one is newer: moved elsewhere since.
  expect(orderOf(orders, madeRow('b', { order: 3, stamps: { order: 51 } }))).toBe(3);

  orders.move(all, idOf('a'), 1);
  await settled();
  expect(orderOf(orders, madeRow('a'))).toBe(1020);
  await asked[1]?.answer();
  expect(orderOf(orders, madeRow('a'))).toBeUndefined();
});

test('a second move goes after the first, with its stamp, and is not undone by its answer', async () => {
  const { asked, orders } = start();
  orders.move(placed(['a', 10], ['b', 20], ['c', 30]), idOf('c'), 1);
  orders.move(placed(['a', 10], ['c', 15], ['b', 20]), idOf('c'), 0);
  await settled();
  expect(asked).toHaveLength(1);
  await asked[0]?.answer();
  expect(orderOf(orders, madeRow('c'))).toBe(-990);
  await asked[1]?.answer(9);
  orders.move(placed(['c', -990], ['a', 10], ['b', 20]), idOf('c'), 2);
  await settled();
  expect(asked[2]?.change.stamp).toBe(9);
});

test('those that make room are written first, and nothing more once the box refuses', async () => {
  const all = placed(['a', 10], ['b', 10], ['c', 40], ['d', 50]);
  const { asked, orders } = start();
  orders.move(all, idOf('d'), 1);
  await settled();
  expect(asked.map((one) => written(one))).toEqual([
    [[idOf('b'), { name: 'order', value: 30 }, null]],
  ]);
  await asked[0]?.answer(5);
  expect(asked[1]?.change).toMatchObject({ session: idOf('d'), body: { value: 20 } });

  const other = start();
  other.orders.move(all, idOf('d'), 1);
  await settled();
  await other.asked[0]?.answer();
  expect(other.asked).toHaveLength(1);
  expect(other.orders.put.now().size).toBe(0);
});
