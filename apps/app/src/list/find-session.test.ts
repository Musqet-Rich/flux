import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { canPutAway } from './can-put-away.ts';
import { findSession } from './find-session.ts';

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

test('the Director and those with a manager are not for the operator to put away', () => {
  const boss = madeRow('boss');
  const lead = madeRow('lead', { reportsTo: 'director' });
  const known = { director: idOf('boss'), leads: new Set(['director']) };
  expect(canPutAway(boss, known)).toBe(false);
  expect(canPutAway(lead, known)).toBe(false);
  expect(canPutAway(madeRow('other'), known)).toBe(true);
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
});
