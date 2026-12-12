import { expect, test } from 'vitest';

import { openDatabase } from './open-database.ts';
import type { PendingPush } from './push-pending-store.ts';
import { pushPendingStore } from './push-pending-store.ts';

// The "needs you" pushes waiting on the operator (ADR 0060 § 2), kept across a restart.

const item = (session: string, seq: number, due: number): PendingPush => ({
  session,
  seq,
  cls: 'needs',
  arrived: 1,
  due,
  step: 'push',
  message: { session, type: 'ask', summary: `q${seq}` },
});

test('keeps each item by session and seq, reads the due ones earliest first, after a reopen', () => {
  const db = openDatabase(':memory:');
  const store = pushPendingStore(db);
  store.put(item('s1', 3, 30));
  store.put(item('s1', 4, 10));
  store.put(item('s2', 1, 20));
  store.put({ ...item('s1', 3, 50), step: 'reminder' });
  const reopened = pushPendingStore(db);
  expect(reopened.due(25).map((p) => [p.session, p.seq])).toEqual([
    ['s1', 4],
    ['s2', 1],
  ]);
  expect(reopened.due(50).at(-1)).toEqual({ ...item('s1', 3, 50), step: 'reminder' });
  reopened.drop('s1', 4);
  expect(reopened.dropSession('s1')).toBe(true);
  expect(reopened.dropSession('s1')).toBe(false);
  expect(reopened.due(100).map((p) => p.session)).toEqual(['s2']);
});

test('a row this build cannot read is dropped, never pushed', () => {
  const db = openDatabase(':memory:');
  const store = pushPendingStore(db);
  const insert = db.prepare(
    'INSERT INTO push_pending (session, seq, class, arrived, due, step, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  insert.run('s1', 1, 'later', 1, 1, 'push', '{"session":"s1","type":"ask","summary":"q"}');
  insert.run('s1', 2, 'needs', 1, 1, 'push', '{"session":"s1"}');
  insert.run('s1', 3, 'needs', 1, 1, 'push', 'not json');
  insert.run('s1', 4, 'needs', 1, 1, 'next', '{"session":"s1","type":"ask","summary":"q"}');
  expect(store.due(10)).toEqual([]);
  expect(db.prepare('SELECT COUNT(*) AS n FROM push_pending').get()?.['n']).toBe(0);
});
