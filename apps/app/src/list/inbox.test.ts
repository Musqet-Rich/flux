import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import type { InboxItem, InboxOptions } from './inbox.ts';
import { inbox } from './inbox.ts';
import { teamOf } from './team-of.ts';

const options: InboxOptions = { now: noon, settleAfter: 3 };
const working = madeState({ run: 'working' });
const needs = madeState({ run: 'needs_you' });

const tree = (items: readonly InboxItem[]): string =>
  items
    .map(({ row, team }) => (team.length === 0 ? row.title : `${row.title}(${tree(team)})`))
    .join(' ');

const show = (rows: SessionRow[], more: Partial<InboxOptions> = {}): Record<string, string> => {
  const groups = inbox(rows, { ...options, ...more });
  return Object.fromEntries(
    Object.entries(groups).flatMap(([name, items]) =>
      items.length === 0 ? [] : [[name, tree(items)]],
    ),
  );
};

test('puts each session in its group, and leaves out what was deleted', () => {
  const until = noon + 1000;
  const rows = [
    madeRow('done'),
    madeRow('asks', { state: needs }),
    madeRow('busy', { state: working }),
    madeRow('later', { place: { place: 'snoozed', until } }),
    madeRow('past', { place: { place: 'settled', turn: 'turn-1' } }),
    madeRow('gone', { deleted: noon }),
    madeRow('back', { deleted: null, active: noon - 1 }),
  ];
  expect(show(rows)).toEqual({
    needs: 'asks done back',
    working: 'busy',
    snoozed: 'later',
    settled: 'past',
  });
});

const at = (since: number): Partial<SessionRow> => ({
  state: madeState({ run: 'working', since }),
});

test('goes by the operator first, then by who came to stand so last', () => {
  const rows = [
    // The newest thing happened here, but it has been at work for longest.
    madeRow('a', { ...at(1), active: noon }),
    madeRow('b', { ...at(3), active: 1 }),
    madeRow('second', { ...at(0), order: 2 }),
    madeRow('first', { ...at(0), order: -1 }),
  ];
  expect(show(rows)).toEqual({ working: 'first second b a' });
  expect(show(rows.toReversed())).toEqual({ working: 'first second b a' });
});

test('shows a team below its head, whatever it does itself', () => {
  const rows = [
    madeRow('builder', { reportsTo: idOf('lead'), state: working }),
    madeRow('lead', { reportsTo: 'director', state: needs }),
    madeRow('boss'),
  ];
  const director = idOf('boss');
  expect(show(rows, { director })).toEqual({ needs: 'boss(lead(builder))' });
  const team = inbox(rows, { ...options, director }).needs.flatMap((one) => teamOf(one));
  expect(team.map(({ row }) => row.title)).toEqual(['lead', 'builder']);
  // Until the Director is known they are still there.
  expect(show(rows)).toEqual({ needs: 'lead(builder) boss' });
});

test('a settled one leaves its team, and its own team stays in sight', () => {
  const rows = [
    madeRow('boss'),
    madeRow('lead', { reportsTo: idOf('boss'), place: { place: 'settled', turn: 'turn-1' } }),
    madeRow('builder', { reportsTo: idOf('lead'), state: working }),
  ];
  expect(show(rows)).toEqual({ needs: 'boss', working: 'builder', settled: 'lead' });
});

test('loses nobody who reports to someone unknown, to itself or in a circle', () => {
  const rows = [
    madeRow('lost', { reportsTo: idOf('nobody') }),
    madeRow('self', { reportsTo: idOf('self') }),
    madeRow('x', { reportsTo: idOf('y') }),
    madeRow('y', { reportsTo: idOf('x') }),
  ];
  expect(show(rows)).toEqual({ needs: 'lost self x(y)' });
  // One whose manager we do not know keeps its place in the order, and does not go to the end.
  const orphan = madeRow('orphan', { reportsTo: idOf('nobody'), order: 1 });
  expect(show([madeRow('plain'), orphan])).toEqual({ needs: 'orphan plain' });
});

test('the one that is open stays in its place, and says how it stands now', () => {
  const rows = [madeRow('open', { state: working }), madeRow('other', { state: working })];
  const hold = { session: idOf('open'), standing: 'needs_you' } as const;
  expect(show(rows, { hold })).toEqual({ needs: 'open', working: 'other' });
  expect(inbox(rows, { ...options, hold }).needs[0]?.standing).toBe('working');
});
