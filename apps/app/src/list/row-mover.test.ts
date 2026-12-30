import type { SessionRow } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { inbox } from './inbox.ts';
import type { InboxItem } from './inbox.ts';
import type { RowOrders } from './row-orders.ts';
import { RowMover } from './row-mover.ts';
import { watched } from '../connection/watched.ts';

const asks = (name: string, since: number, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { state: madeState({ run: 'needs_you', since }), ...more });
const rows = [
  asks('a', 30),
  asks('b', 20),
  asks('c', 10),
  madeRow('done'),
  asks('lead', 5),
  asks('member', 4, { reportsTo: idOf('lead') }),
  madeRow('boss'),
  madeRow('past', { place: { place: 'settled', turn: 'turn-1' } }),
];

const start = (): {
  mover: RowMover;
  move: ReturnType<typeof vi.fn<RowOrders['move']>>;
  item: (name: string) => InboxItem;
} => {
  const move = vi.fn<RowOrders['move']>();
  const mover = new RowMover({
    order: { move, put: watched(new Map()) },
    notMoved: vi.fn<() => void>(),
  });
  const all = inbox(rows, {
    now: noon,
    settleAfter: 'off',
    leads: new Set([idOf('lead')]),
    director: idOf('boss'),
  });
  mover.show(all);
  const items = Object.values(all).flat();
  return {
    mover,
    move,
    item: (name) => {
      const own = [...items, ...items.flatMap(({ team }) => team)];
      const found = own.find(({ row }) => row.title === name);
      if (found === undefined) throw new Error(`no ${name}`);
      return found;
    },
  };
};

test('the menu offers only what can be done', () => {
  const { mover, item } = start();
  const labels = (name: string): string[] => mover.choices(item(name)).map(({ label }) => label);
  expect(labels('a')).toEqual(['Move down']);
  expect(labels('b')).toEqual(['Move up', 'Move down']);
  // It is below those that ask something, whatever is done.
  expect(labels('lead')).toEqual(['Move up']);
  expect(labels('done')).toEqual(['Move up']);
  // In a team, the Director and one that is put away.
  expect(labels('member')).toEqual([]);
  expect(labels('boss')).toEqual([]);
  expect(labels('past')).toEqual([]);
});

test('moves by one among those like it, and says where it is now', () => {
  const { mover, move, item } = start();
  mover.choices(item('b'))[0]?.choose();
  expect(move.mock.calls[0]?.[0].map(({ row }) => row.session)).toEqual(
    ['a', 'b', 'c', 'lead'].map((name) => idOf(name)),
  );
  expect(move.mock.calls[0]?.slice(1)).toEqual([idOf('b'), 0]);
  expect(mover.said.now()).toBe('b is now 1 of 4');
  mover.moveBy(idOf('a'), -1);
  mover.moveBy(idOf('lead'), 1);
  mover.moveBy(idOf('member'), 1);
  expect(move).toHaveBeenCalledTimes(1);
});
