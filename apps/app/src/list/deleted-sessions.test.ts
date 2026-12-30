import { expect, test } from 'vitest';

import { madeRow, noon } from '../../test/made-row.ts';
import { deletedSessions } from './deleted-sessions.ts';

const hour = 60 * 60 * 1000;
const ago = (hours: number): { deleted: number } => ({ deleted: noon - hours * hour });

test('says for how long each can be brought back, the last one first', () => {
  const rows = [
    madeRow('there'),
    madeRow('back', { deleted: null }),
    madeRow('old', ago(5 * 24 + 1)),
    madeRow('now', ago(0)),
    madeRow('today', ago(6 * 24 + 1)),
    madeRow('soon', ago(7 * 24 - 0.5)),
    madeRow('over', ago(7 * 24)),
  ];
  const all = deletedSessions(rows, noon).map(({ row, left }) => [row.title, left]);
  expect(all).toEqual([
    ['now', '7 days left'],
    ['old', '1 day left'],
    ['today', '23 hours left'],
    ['soon', 'Less than an hour left'],
  ]);
});
