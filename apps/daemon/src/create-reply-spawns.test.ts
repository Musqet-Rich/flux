import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createReplySpawns } from './create-reply-spawns.ts';

// #226: a session spawned with the reply-is-status line, then given a live parent, is named once.

const sessions = (rows: Partial<SessionSummary>[]) => ({
  list: () => rows as SessionSummary[],
});

test('a flat session given a live parent after it spawned is named once', () => {
  const rows: Partial<SessionSummary>[] = [
    { session: 'fm', chain: true, manager: true },
    { session: 'w' },
  ];
  const store = sessions(rows);
  const spawns = createReplySpawns();
  spawns.spawned(store, 'w');
  expect(spawns.lapsed(store)).toEqual([]);
  rows[1] = { session: 'w', parent: 'fm' };
  expect(spawns.lapsed(store)).toEqual(['w']);
  expect(spawns.lapsed(store)).toEqual([]);
});

test('a session spawned under a live parent, or forgotten, is never named', () => {
  const rows: Partial<SessionSummary>[] = [
    { session: 'fm', chain: true, manager: true },
    { session: 'cap', parent: 'fm' },
    { session: 'w' },
  ];
  const store = sessions(rows);
  const spawns = createReplySpawns();
  spawns.spawned(store, 'cap');
  spawns.spawned(store, 'w');
  spawns.forget('w');
  rows[2] = { session: 'w', parent: 'fm' };
  expect(spawns.lapsed(store)).toEqual([]);
});

test('a parent archived is no live parent: the line still holds', () => {
  const rows: Partial<SessionSummary>[] = [
    { session: 'gone', chain: true, manager: true, archived: true },
    { session: 'w' },
  ];
  const store = sessions(rows);
  const spawns = createReplySpawns();
  spawns.spawned(store, 'w');
  rows[1] = { session: 'w', parent: 'gone' };
  expect(spawns.lapsed(store)).toEqual([]);
});

test('an agent that exits takes its record with it, but never a newer agent’s', () => {
  const rows: Partial<SessionSummary>[] = [
    { session: 'fm', chain: true, manager: true },
    { session: 'w' },
  ];
  const store = sessions(rows);
  const spawns = createReplySpawns();
  const first = spawns.spawned(store, 'w');
  const second = spawns.spawned(store, 'w');
  first();
  rows[1] = { session: 'w', parent: 'fm' };
  expect(spawns.lapsed(store)).toEqual(['w']);
  spawns.spawned(store, 'v');
  second();
  rows[1] = { session: 'w' };
  const third = spawns.spawned(store, 'w');
  third();
  rows[1] = { session: 'w', parent: 'fm' };
  expect(spawns.lapsed(store)).toEqual([]);
});
