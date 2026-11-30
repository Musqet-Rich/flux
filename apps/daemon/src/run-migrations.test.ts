import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { openDatabase } from './open-database.ts';
import { runMigrations } from './run-migrations.ts';

// A bare events table (open-database.ts schema) and the sessions columns the migrations touch, on
// a fresh db whose `user_version` starts at 0, so a migration below its version actually runs,
// unlike `openDatabase`, which has already migrated the handle it returns.
const openEvents = (): DatabaseSync => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE events (session TEXT NOT NULL, seq INTEGER NOT NULL, ts TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, parent TEXT, PRIMARY KEY (session, seq)) WITHOUT ROWID',
  );
  db.exec('CREATE TABLE sessions (session TEXT PRIMARY KEY, opener TEXT)');
  return db;
};

const insert = (db: DatabaseSync, seq: number, payload: Record<string, unknown>): void => {
  db.prepare(
    'INSERT INTO events (session, seq, ts, type, payload, parent) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('s', seq, '2026-08-29T10:00:00.000Z', 'session.created', JSON.stringify(payload), null);
};

const userVersion = (db: DatabaseSync): unknown =>
  db.prepare('PRAGMA user_version').get()?.['user_version'];

const oldRow = { repo: '/r', worktree: '/w', branch: 'b', base: 'abc', agent: 'claude' };
const newRow = { repo: '/r', worktree: '/w', branch: 'b', base: 'abc', harness: 'claude' };

test('migration 001 rescues a pre-harness row the event log would otherwise reject', () => {
  const db = openEvents();
  insert(db, 1, oldRow);
  const log = createEventLog({ db });
  // The un-migrated `agent`-shaped payload fails the strict guard on read.
  expect(() => log.read('s', 0)).toThrow(/stored event 1 is invalid/u);
  runMigrations(db);
  // Now it reads as a valid `session.created` with `harness` and no `agent`.
  expect(log.read('s', 0).events[0]?.payload).toEqual(newRow);
  expect(userVersion(db)).toBe(2);
});

test('running migrations twice is a no-op and leaves the version at the latest', () => {
  const db = openEvents();
  insert(db, 1, oldRow);
  runMigrations(db);
  const afterFirst = db.prepare('SELECT payload FROM events WHERE seq = 1').get()?.['payload'];
  runMigrations(db);
  const afterSecond = db.prepare('SELECT payload FROM events WHERE seq = 1').get()?.['payload'];
  expect(afterSecond).toBe(afterFirst);
  expect(JSON.parse(String(afterSecond))).toEqual(newRow);
  expect(userVersion(db)).toBe(2);
});

test('a row already at the new shape is left untouched', () => {
  const db = openEvents();
  insert(db, 1, newRow);
  runMigrations(db);
  expect(createEventLog({ db }).read('s', 0).events[0]?.payload).toEqual(newRow);
  expect(userVersion(db)).toBe(2);
});

test('a fresh db migrates to the latest and round-trips a new session.created event', () => {
  const db = openDatabase(':memory:');
  // openDatabase already ran the migrations on this handle.
  expect(userVersion(db)).toBe(2);
  const log = createEventLog({ db });
  log.append('s', {
    type: 'session.created',
    payload: { repo: '/r', worktree: '/w', branch: 'b', base: 'abc', harness: 'pi' },
  });
  expect(log.read('s', 0).events[0]?.payload).toEqual({
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'abc',
    harness: 'pi',
  });
});

const acted = (db: DatabaseSync, session: string, seq: number, payload: unknown): void => {
  db.prepare(
    'INSERT INTO events (session, seq, ts, type, payload, parent) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(session, seq, '2026-11-01T10:00:00.000Z', 'manager.acted', JSON.stringify(payload), null);
};

const openerOf = (db: DatabaseSync, session: string): unknown =>
  db.prepare('SELECT opener FROM sessions WHERE session = ?').get(session)?.['opener'];

test('migration 002 finds the opener of an older session from its manager.acted open event', () => {
  const db = openEvents();
  for (const session of ['child', 'mine', 'solo', 'set']) {
    db.prepare('INSERT INTO sessions (session, opener) VALUES (?, NULL)').run(session);
  }
  db.prepare("UPDATE sessions SET opener = 'kept' WHERE session = 'set'").run();
  // The open lands on the new session's own log; later verbs by other managers do not count.
  acted(db, 'child', 1, { actor: 'mgr', action: 'open', target: 'child', detail: 'x' });
  acted(db, 'child', 2, { actor: 'other', action: 'send', target: 'child', detail: 'x' });
  // Only a send: the operator opened it, so it has no opener.
  acted(db, 'mine', 1, { actor: 'mgr', action: 'send', target: 'mine', detail: 'x' });
  acted(db, 'set', 1, { actor: 'mgr', action: 'open', target: 'set', detail: 'x' });
  runMigrations(db);
  expect(openerOf(db, 'child')).toBe('mgr');
  expect(openerOf(db, 'mine')).toBeNull();
  expect(openerOf(db, 'solo')).toBeNull();
  // A recorded opener is never overwritten, so a re-run changes nothing.
  expect(openerOf(db, 'set')).toBe('kept');
  db.exec('PRAGMA user_version = 1');
  runMigrations(db);
  expect(openerOf(db, 'child')).toBe('mgr');
});
