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

// ADR 0063 slice 9: an older build's `urgent` row still waits out quiet hours, as `needs`.
test('an urgent row from an older build reads as needs', () => {
  const db = openDatabase(':memory:');
  const insert = db.prepare(
    'INSERT INTO push_pending (session, seq, class, arrived, due, step, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  insert.run('s1', 1, 'urgent', 1, 1, 'held', '{"session":"s1","type":"notify","summary":"down"}');
  expect(
    pushPendingStore(db)
      .due(10)
      .map((p) => [p.cls, p.message.summary]),
  ).toEqual([['needs', 'down']]);
});

const message = (seq: number, chosen: unknown): string =>
  JSON.stringify({ session: 's1', type: 'notify', summary: `q${seq}`, chosen });

// ADR 0061: the chosen mark is read only when it is JSON `true`; dropChosen removes only those.
test('a chosen mark other than true reads as not chosen; dropChosen leaves those rows', () => {
  const db = openDatabase(':memory:');
  const store = pushPendingStore(db);
  const raw = db.prepare(
    `INSERT INTO push_pending (session, seq, class, arrived, due, step, message)
      VALUES ('s1', ?, 'needs', 1, 1, 'held', ?)`,
  );
  raw.run(1, message(1, true));
  raw.run(2, message(2, 'yes'));
  raw.run(3, message(3, 1));
  raw.run(-1, JSON.stringify({ session: 's1', type: 'storm', summary: 'storm' }));
  expect(store.due(1).map((p) => [p.seq, p.chosen])).toEqual([
    [1, true],
    [2, undefined],
    [3, undefined],
    [-1, undefined],
  ]);
  expect([store.dropChosen('s1'), store.dropChosen('s1')]).toEqual([true, false]);
  expect(store.due(1).map((p) => p.seq)).toEqual([2, 3, -1]);
});

test('dropChosen skips a row whose message is not JSON rather than failing', () => {
  const db = openDatabase(':memory:');
  const store = pushPendingStore(db);
  const raw = db.prepare(
    `INSERT INTO push_pending (session, seq, class, arrived, due, step, message)
      VALUES ('s1', ?, 'needs', 1, 1, 'held', ?)`,
  );
  raw.run(1, message(1, true));
  raw.run(2, 'not json');
  expect(store.dropChosen('s1')).toBe(true);
  expect(
    db
      .prepare('SELECT seq FROM push_pending')
      .all()
      .map((r) => r['seq']),
  ).toEqual([2]);
});
