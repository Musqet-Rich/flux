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
  expect(canPutAway(boss, true, idOf('boss'))).toBe(false);
  expect(canPutAway(boss, true, idOf('other'))).toBe(true);
  expect(canPutAway(madeRow('lead', { reportsTo: 'director' }), false, idOf('boss'))).toBe(false);
  // Not known yet, so one with a team may be it.
  const { director } = { ...judge, director: undefined };
  expect(canPutAway(boss, true, director)).toBe(false);
  expect(canPutAway(boss, false, director)).toBe(true);
});
