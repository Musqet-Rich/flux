import type { SearchHit } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow } from '../../test/made-row.ts';
import { searchRows } from './search-rows.ts';

const now = 10_000_000;
const place = { log: 'boxA-boxA_boxA-boxA_01.run1', seq: 3 };
const hit = (more: Partial<SearchHit>): SearchHit => ({
  session: idOf('one'),
  place,
  text: 'the relay is up',
  ...more,
});
const sessions = [
  madeRow('one', { title: 'The Relay', active: now - 60_000 }),
  madeRow('two', { title: 'Crème brûlée', active: now }),
  madeRow('three', { title: ' ', active: now - 1 }),
];
const pages = [{ id: 'boxes', name: 'Boxes' }];
const rowsFor = (typed: string, hits: SearchHit[] = []): string[] =>
  searchRows(typed, { sessions, hits, pages, now }).map(
    ({ group, text, about }) => `${group}: ${text} (${about ?? ''})`,
  );

test('before anything is typed there are the sessions in which something happened last', () => {
  expect(rowsFor('')).toEqual([
    'Sessions: Crème brûlée (now)',
    'Sessions: No title (now)',
    'Sessions: The Relay (1m)',
    'Settings: Boxes ()',
  ]);
  const many = Array.from({ length: 9 }, (_, at) => madeRow(`s${String(at)}`));
  const rows = searchRows('', { sessions: many, hits: [], pages: [], now });
  expect(rows).toHaveLength(5);
});

test('titles and settings are found as the box finds messages, and signs alone find nothing', () => {
  expect(rowsFor('brul CREME')).toEqual(['Sessions: Crème brûlée (now)']);
  expect(rowsFor('elay')).toEqual([]);
  expect(rowsFor('box')).toEqual(['Settings: Boxes ()']);
  expect(rowsFor('"*')).toEqual([]);
});

test('a message says who wrote it, where and when, and leads to its place', () => {
  const said = hit({ by: 'agent', title: 'Watch it', time: now - 120_000 });
  expect(rowsFor('up', [said, hit({})])).toEqual([
    'Messages: the relay is up (Agent · Watch it · 2m)',
    'Messages: the relay is up ()',
  ]);
  const [row] = searchRows('up', { sessions, hits: [said], pages, now });
  expect(row?.goal).toEqual({ to: 'session', session: idOf('one'), place });
});

test('a title from the box is shown only if the list lacks that session', () => {
  const old = hit({ session: idOf('old'), by: 'title', text: 'An old relay' });
  expect(rowsFor('relay', [hit({ by: 'title', text: 'The Relay' }), old])).toEqual([
    'Sessions: The Relay (1m)',
    'Sessions: An old relay ()',
  ]);
});
