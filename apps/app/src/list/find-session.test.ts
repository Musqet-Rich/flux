import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { findSession } from './find-session.ts';
import { mayPlace } from './may-place.ts';

const { canPutAway, canMove } = mayPlace;
const judge = { now: noon, settleAfter: 3, director: idOf('boss'), leads: new Set<string>() };

test('finds the session that is open, with how it stands', () => {
  const rows = [
    madeRow('boss'),
    madeRow('one', { state: madeState({ run: 'working' }), queued: 1 }),
  ];
  expect(findSession(idOf('one'), rows, [], judge)).toMatchObject({
    row: rows[1],
    since: noon,
    standing: 'working',
    line: 'Working. 1 message waits',
    box: undefined,
    canPutAway: true,
  });
  expect(findSession(idOf('boss'), rows, [], judge)?.canPutAway).toBe(false);
  expect(findSession(idOf('gone'), rows, [], judge)).toBeUndefined();
  expect(findSession(undefined, rows, [], judge)).toBeUndefined();
});

test('all but the Director can be put away, and only those without a manager moved', () => {
  const boss = madeRow('boss');
  const lead = madeRow('lead', { reportsTo: 'director' });
  const known = { director: idOf('boss'), leads: new Set(['director']) };
  expect(canPutAway(boss, known)).toBe(false);
  expect(canPutAway(lead, known)).toBe(true);
  expect(canMove(lead, known)).toBe(false);
  expect(canMove(boss, known)).toBe(false);
  expect(canPutAway(madeRow('other'), known)).toBe(true);
  expect(canMove(madeRow('other'), known)).toBe(true);
});

test('while nobody has said who the Director is, none that may be it is put away', () => {
  const boss = madeRow('boss');
  const other = madeRow('other');
  const byId = new Set([boss.session]);
  expect(canPutAway(boss, { leads: byId })).toBe(false);
  expect(canPutAway(other, { leads: byId })).toBe(true);
  // Its Leads report to `director`, so it may be either of the two.
  expect(canPutAway(boss, { leads: new Set(['director']) })).toBe(false);
  expect(canPutAway(other, { leads: new Set(['director']) })).toBe(false);
  // There is none, so one with a team is like any other.
  expect(canPutAway(boss, { director: null, leads: byId })).toBe(true);
  expect(canPutAway(other, { director: null, leads: new Set(['director']) })).toBe(true);
});

test('one that waits for its manager is said to, unless there is none or the operator is needed', () => {
  const state = madeState({ run: 'needs_you', why: 'question' });
  const settled = { place: { place: 'settled', turn: 'turn-1', at: noon } } as const;
  const stands = (more: Partial<SessionRow>, lead: Partial<SessionRow> = {}): unknown[] => {
    const row = madeRow('one', { state, reportsTo: idOf('lead'), ...more });
    const all = [row, madeRow('boss'), madeRow('lead', lead)];
    const found = findSession(row.session, all, [], judge);
    return [found?.isForManager, found?.stands];
  };
  expect(stands({})).toEqual([true, 'Needs its manager']);
  expect(stands({ reportsTo: 'director' })).toEqual([true, 'Needs its manager']);
  expect(stands({ reportNeeds: 'operator' })).toEqual([false, 'Needs you']);
  expect(stands({ reportsTo: null })).toEqual([false, 'Needs you']);
  expect(stands({ reportsTo: idOf('gone') })).toEqual([false, 'Needs you']);
  expect(stands({ state: madeState() }).at(0)).toBe(false);
  expect(stands({}, { ...settled, state: madeState() })).toEqual([false, 'Needs you']);
});
