import type { SessionRow, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { countGroups } from './count-groups.ts';
import type { InboxItem, InboxOptions } from './inbox.ts';
import { inbox } from './inbox.ts';
import { teamOf } from './team-of.ts';

const options: InboxOptions = { now: noon, settleAfter: 3, leads: new Set() };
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

test('puts each session in its group', () => {
  const until = noon + 1000;
  const rows = [
    madeRow('done'),
    madeRow('asks', { state: needs }),
    madeRow('busy', { state: working }),
    madeRow('later', { place: { place: 'snoozed', until } }),
    madeRow('past', { place: { place: 'settled', turn: 'turn-1' } }),
  ];
  expect(show(rows)).toEqual({
    needs: 'asks done',
    working: 'busy',
    snoozed: 'later',
    settled: 'past',
  });
});

const at = (since: number): Partial<SessionRow> => ({
  state: madeState({ run: 'working', since }),
});

test('goes by who came to stand so last, or by where the operator put it since', () => {
  const rows = [
    // The newest thing happened here, but it has been at work for longest.
    madeRow('a', { ...at(1), active: noon }),
    madeRow('b', { ...at(3), active: 1 }),
    // Between those two, and above all.
    madeRow('second', { ...at(0), order: -2, stamps: { order: 5 } }),
    madeRow('first', { ...at(0), order: -9, stamps: { order: 5 } }),
    // It was put on top before, and has come to stand so anew.
    madeRow('last', { ...at(0.5), order: -99, stamps: { order: 0 } }),
  ];
  expect(show(rows)).toEqual({ working: 'first b second a last' });
  expect(show(rows.toReversed())).toEqual({ working: 'first b second a last' });
  // With nothing between them the order is still the same each time.
  const same = [madeRow('x', at(1)), madeRow('y', at(1))];
  expect(show(same)).toEqual({ working: 'x y' });
  expect(show(same.toReversed())).toEqual({ working: 'x y' });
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
  const orphan = madeRow('orphan', {
    reportsTo: idOf('nobody'),
    order: -noon * 2,
    stamps: { order: noon * 2 },
  });
  expect(show([madeRow('plain'), orphan])).toEqual({ needs: 'orphan plain' });
});

test('the one that is open stays in its place, and says how it stands now', () => {
  const rows = [madeRow('open', { state: working }), madeRow('other', { state: working })];
  const hold = { session: idOf('open'), standing: 'needs_you', since: noon } as const;
  expect(show(rows, { hold })).toEqual({ needs: 'open', working: 'other' });
  expect(inbox(rows, { ...options, hold }).needs[0]?.standing).toBe('working');
});

const asks = (name: string, since: number): SessionRow =>
  madeRow(name, { state: madeState({ run: 'needs_you', since }) });

test('the open one does not move inside its group either, while it works and is done', () => {
  const others = [asks('a', 30), asks('b', 20)];
  const hold = { session: idOf('open'), standing: 'needs_you', since: 10 } as const;
  const order = { needs: 'a b open' };
  expect(show([...others, asks('open', 10)], { hold })).toEqual(order);
  const later = { state: madeState({ run: 'working', since: 40 }) };
  expect(show([...others, madeRow('open', later)], { hold })).toEqual(order);
  expect(show([...others, asks('open', 50)], { hold })).toEqual(order);
  expect(show([...others, asks('open', 50)])).toEqual({ needs: 'open a b' });
});

test('a group counts those that belong in it, also while one is held elsewhere', () => {
  const rows = [madeRow('open', { state: working }), madeRow('other', { state: working })];
  const hold = { session: idOf('open'), standing: 'needs_you', since: 1 } as const;
  const groups = inbox(rows, { ...options, hold });
  expect(groups.needs).toHaveLength(1);
  expect(countGroups(groups)).toEqual({ needs: 0, working: 2, snoozed: 0, settled: 0 });
});

const titles = (items: readonly InboxItem[]): string[] =>
  items.flatMap((one) => [one, ...teamOf(one)]).map(({ row }) => row.title);
const director = idOf('boss');
const lead = (name: string, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { reportsTo: 'director', ...more });
const builder = (name: string, of: string, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { reportsTo: idOf(of), ...more });

const orderWith = (state: SessionState): string => {
  const team = [lead('Part 2', { state }), lead('Part 10'), lead('Part 1')];
  return tree(inbox([madeRow('boss'), ...team], { ...options, director }).needs);
};

test('a team keeps its order while they come to stand otherwise', () => {
  const states = [
    working,
    needs,
    madeState({ since: 99 }),
    madeState({ run: 'working', since: 9 }),
  ];
  expect(new Set(states.map((state) => orderWith(state)))).toEqual(
    new Set(['boss(Part 1 Part 2 Part 10)']),
  );
});

test.each([
  [
    'Leads without a Director',
    [lead('lead'), builder('one', 'lead')],
    null,
    { needs: 'lead(one)' },
  ],
  ['a Lead whose Director is not there', [lead('lead')], idOf('gone'), { needs: 'lead' }],
  [
    'a Builder whose Lead is settled',
    [
      madeRow('boss'),
      lead('lead', { place: { place: 'settled', turn: 'turn-1' } }),
      builder('one', 'lead'),
    ],
    director,
    { needs: 'boss one', settled: 'lead' },
  ],
  [
    'a Builder whose Lead is deleted',
    [madeRow('boss'), builder('one', 'lead')],
    director,
    { needs: 'boss one' },
  ],
])('%s have a place of their own, each once', (_name, rows, named, groups) => {
  expect(show(rows, { director: named })).toEqual(groups);
  const all = Object.values(inbox(rows, { ...options, director: named })).flat();
  expect(titles(all).toSorted()).toEqual(rows.map(({ title }) => title).toSorted());
});

test('of a team only what needs the operator says so, and all of one that has no manager', () => {
  const asking = { state: madeState({ run: 'needs_you', why: 'question' }) };
  const rows = [
    madeRow('boss', asking),
    lead('for the Director', asking),
    lead('for you', { ...asking, reportNeeds: 'operator' }),
    builder('left alone', 'nobody', asking),
  ];
  const { needs: heads, working: busy } = inbox(rows, { ...options, director });
  const teams = [...heads, ...busy].flatMap((one) => teamOf(one));
  const hot = [heads, busy, teams].flat().filter(({ needsYou }) => needsYou);
  expect(hot.map(({ row }) => row.title).toSorted()).toEqual(['boss', 'for you', 'left alone']);
});
