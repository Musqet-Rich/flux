import { expect, test } from 'vitest';

import { idOf, madeRow, noon } from '../../test/made-row.ts';
import { findSession } from './find-session.ts';
import { shownSessions } from './shown-sessions.ts';

test('leaves out what was deleted, and knows who has a team', () => {
  const rows = [
    madeRow('gone', { deleted: noon, reportsTo: idOf('back') }),
    madeRow('back', { deleted: null }),
    madeRow('one', { reportsTo: idOf('lead') }),
  ];
  const { state, sessions, leads } = shownSessions({ state: 'ready', leftOut: 0, sessions: rows });
  expect(state).toBe('ready');
  expect(sessions.map(({ title }) => title)).toEqual(['back', 'one']);
  expect([...leads]).toEqual([idOf('lead')]);
});

test('finds the session that is open, and since when it stands so', () => {
  const judge = { now: noon, settleAfter: 3, leads: new Set<string>() };
  const rows = [madeRow('one'), madeRow('two', { active: 5 })];
  expect(findSession(idOf('two'), rows, judge)).toEqual({
    row: rows[1],
    standing: 'settled',
    since: 5,
  });
  expect(findSession(idOf('gone'), rows, judge)).toBeUndefined();
});
