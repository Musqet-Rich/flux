import { expect, test } from 'vitest';

import { idOf, madeRow, noon } from '../../test/made-row.ts';
import { shownSessions } from './shown-sessions.ts';

test('keeps what was deleted apart, and knows who has a team', () => {
  const rows = [
    madeRow('gone', { deleted: noon, reportsTo: idOf('back') }),
    madeRow('back', { deleted: null }),
    madeRow('one', { reportsTo: idOf('lead') }),
  ];
  const view = { state: 'ready', leftOut: 0, sessions: rows } as const;
  const { state, sessions, known, leads, deleted } = shownSessions(view, new Map(), noon);
  expect(state).toBe('ready');
  expect(sessions.map(({ title }) => title)).toEqual(['back', 'one']);
  expect(known).toHaveLength(2);
  expect([...leads]).toEqual([idOf('lead')]);
  expect(deleted.map(({ row }) => row.title)).toEqual(['gone']);
});

test('one that the box leaves out of the list is known, and not in it', () => {
  const rows = [madeRow('old', { unlisted: true }), madeRow('one')];
  const view = { state: 'ready', leftOut: 0, sessions: rows } as const;
  const { sessions, known } = shownSessions(view, new Map(), noon);
  expect(sessions.map(({ title }) => title)).toEqual(['one']);
  expect(known.map(({ title }) => title)).toEqual(['old', 'one']);
});
