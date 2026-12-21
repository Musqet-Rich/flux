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
  db.exec(
    'CREATE TABLE sessions (session TEXT PRIMARY KEY, opener TEXT, report_kind TEXT, report_summary TEXT, report_seq INTEGER, report_at TEXT)',
  );
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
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
  expect(userVersion(db)).toBe(6);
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
  expect(userVersion(db)).toBe(6);
});

test('a row already at the new shape is left untouched', () => {
  const db = openEvents();
  insert(db, 1, newRow);
  runMigrations(db);
  expect(createEventLog({ db }).read('s', 0).events[0]?.payload).toEqual(newRow);
  expect(userVersion(db)).toBe(6);
});

test('a fresh db migrates to the latest and round-trips a new session.created event', () => {
  const db = openDatabase(':memory:');
  // openDatabase already ran the migrations on this handle.
  expect(userVersion(db)).toBe(6);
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

const logged = (
  db: DatabaseSync,
  row: { session: string; seq: number; type: string; payload: unknown; parent?: string },
): void => {
  db.prepare(
    'INSERT INTO events (session, seq, ts, type, payload, parent) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    row.session,
    row.seq,
    `2026-11-0${row.seq}T10:00:00.000Z`,
    row.type,
    JSON.stringify(row.payload),
    row.parent ?? null,
  );
};

const reportOf = (db: DatabaseSync, session: string): unknown =>
  db
    .prepare(
      'SELECT report_kind, report_summary, report_seq, report_at FROM sessions WHERE session = ?',
    )
    .get(session);

const notify = (level: string, summary: string) => ({ level, summary });

// #232: a session that last reported before the report columns existed lists its last report.
test('migration 003 folds the newest top-level notify or ask into the last report', () => {
  const db = openEvents();
  for (const session of ['done', 'asked', 'quiet', 'kept']) {
    db.prepare('INSERT INTO sessions (session) VALUES (?)').run(session);
  }
  logged(db, { session: 'done', seq: 1, type: 'notify', payload: notify('info', 'started') });
  logged(db, {
    session: 'done',
    seq: 2,
    type: 'notify',
    payload: notify('done', 'status: PR merged / needs: none / next: nothing'),
  });
  // A subagent's notify is its work, not the session's outcome.
  logged(db, {
    session: 'done',
    seq: 3,
    type: 'notify',
    payload: notify('blocked', 'sub'),
    parent: 'tool-1',
  });
  logged(db, { session: 'done', seq: 4, type: 'msg.assistant', payload: { text: 'bye' } });
  logged(db, { session: 'asked', seq: 1, type: 'notify', payload: notify('info', 'working') });
  const ask = { askId: 'a1', question: 'Ship it?\nor not', timeoutAt: '2026-11-02T10:00:00.000Z' };
  logged(db, { session: 'asked', seq: 2, type: 'ask', payload: ask });
  logged(db, { session: 'quiet', seq: 1, type: 'msg.assistant', payload: { text: 'hi' } });
  logged(db, { session: 'kept', seq: 1, type: 'notify', payload: notify('done', 'old') });
  db.prepare(
    "UPDATE sessions SET report_kind = 'progress', report_summary = 'live', report_seq = 9, report_at = 'x' WHERE session = 'kept'",
  ).run();
  runMigrations(db);
  expect(reportOf(db, 'done')).toEqual({
    report_kind: 'done',
    report_summary: 'PR merged',
    report_seq: 2,
    report_at: '2026-11-02T10:00:00.000Z',
  });
  expect(reportOf(db, 'asked')).toMatchObject({
    report_kind: 'question',
    report_summary: 'Ship it?',
  });
  expect(reportOf(db, 'quiet')).toMatchObject({ report_kind: null });
  // A report folded live is never overwritten.
  expect(reportOf(db, 'kept')).toMatchObject({ report_kind: 'progress', report_summary: 'live' });
});

// A payload that does not parse, or fails its guard, is skipped; it never stops the daemon booting.
test('migration 003 leaves a session with a malformed newest report unfolded', () => {
  const db = openEvents();
  for (const session of ['broken', 'odd']) {
    db.prepare('INSERT INTO sessions (session) VALUES (?)').run(session);
  }
  db.prepare(
    "INSERT INTO events (session, seq, ts, type, payload) VALUES ('broken', 1, 'x', 'notify', '{not json')",
  ).run();
  logged(db, { session: 'odd', seq: 1, type: 'notify', payload: { level: 7 } });
  runMigrations(db);
  expect(reportOf(db, 'broken')).toMatchObject({ report_kind: null });
  expect(reportOf(db, 'odd')).toMatchObject({ report_kind: null });
});

// The report modes' state from before ADR 0063 § 5.1, as a box that ran them has it.
const columnsOf = (db: DatabaseSync, table: string): unknown[] =>
  db
    .prepare('SELECT name FROM pragma_table_info(?)')
    .all(table)
    .map((row) => row['name']);

test('migration 004 drops the report modes and keeps who sent each write', () => {
  const db = openEvents();
  db.exec(`CREATE TABLE report_defaults (manager TEXT, session TEXT, report TEXT);
    CREATE TABLE report_sends (session TEXT, seq INTEGER, manager TEXT, report TEXT, batch INTEGER);
    CREATE TABLE inbox (manager TEXT, id TEXT, batch INTEGER, progress INTEGER);
    INSERT INTO report_sends VALUES ('c', 3, 'g', 'batch', 0);
    INSERT INTO inbox VALUES ('g', 'e1', 0, 1);
    PRAGMA user_version = 3;`);
  runMigrations(db);
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE name = 'report_defaults'").all();
  expect(tables).toEqual([]);
  expect(columnsOf(db, 'report_sends')).toEqual(['session', 'seq', 'manager']);
  expect(columnsOf(db, 'inbox')).toEqual(['manager', 'id', 'progress']);
  expect(db.prepare('SELECT * FROM report_sends').all()).toEqual([
    { session: 'c', seq: 3, manager: 'g' },
  ]);
  db.exec('PRAGMA user_version = 3');
  runMigrations(db);
  expect(columnsOf(db, 'report_sends')).toEqual(['session', 'seq', 'manager']);
  expect(userVersion(db)).toBe(6);
});

test('migration 005 drops the ask-tool switch and keeps every other setting', () => {
  const db = openEvents();
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  put.run('ask_tool', 'off');
  put.run('flux', '{"routing":false}');
  put.run('chain_agents', '["director"]');
  runMigrations(db);
  const rows = db.prepare('SELECT key, value FROM settings ORDER BY key').all();
  expect(rows.map((r) => [r['key'], r['value']])).toEqual([
    ['chain_agents', '["director"]'],
    ['flux', '{"routing":false}'],
  ]);
  expect(userVersion(db)).toBe(6);
});

// An older box's inbox, with an ask entry open in each state and one already settled.
test('migration 006 drops the open ask entries an older inbox holds and nothing else', () => {
  const db = openEvents();
  db.exec(`CREATE TABLE inbox (manager TEXT, id TEXT, kind TEXT, state TEXT, ask_id TEXT,
      updated_at TEXT);
    INSERT INTO inbox VALUES ('g', 'e1', 'ask', 'queued', 'a1', 'old'),
      ('g', 'e2', 'ask', 'in_flight', 'a2', 'old'), ('g', 'e3', 'ask', 'delivered', 'a3', 'old'),
      ('g', 'e4', 'done', 'queued', NULL, 'old');
    PRAGMA user_version = 5;`);
  runMigrations(db);
  const rows = db.prepare('SELECT id, state, updated_at FROM inbox ORDER BY id').all();
  expect(rows.map((r) => [r['id'], r['state']])).toEqual([
    ['e1', 'dropped'],
    ['e2', 'dropped'],
    ['e3', 'delivered'],
    ['e4', 'queued'],
  ]);
  expect(Number.isFinite(Date.parse(String(rows[0]?.['updated_at'])))).toBe(true);
  expect(rows[2]?.['updated_at']).toBe('old');
  expect(userVersion(db)).toBe(6);
});
