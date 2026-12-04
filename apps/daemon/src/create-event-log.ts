import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { DaemonError } from './daemon-error.ts';

// Append-only per-session log with a gapless seq (protocol.md § 5, ADR 0006). This is the
// source of truth for everything the PWA shows; the sync model in architecture.md rests on
// seq being dense, so append is the only writer and it runs inside one transaction.

// A discriminated union over every event type, so narrowing on `type` narrows `payload`.
// `parent` is the Agent call a subagent's event belongs to (protocol.md § 5), absent otherwise.
export type EventInput = {
  [T in EventType]: { type: T; payload: EventPayloads[T]; parent?: string };
}[EventType];

export interface EventPage {
  events: FluxEvent[];
  complete: boolean;
}

export interface EventLog {
  append: (session: string, input: EventInput) => FluxEvent;
  read: (session: string, since: number, limit?: number) => EventPage;
  lastSeq: (session: string) => number;
  // The newest event of one type in a session's log, or null when it has none: what a
  // supervisor needs to pick up where the last daemon left off without reading the log.
  lastOfType: (session: string, type: string) => FluxEvent | null;
  // The newest top-level events (no subagent's) of the given types, across every session or one,
  // newest first: what a manager's flux_events_read pages through (manager-events.ts).
  newest: (filter: EventFilter) => FluxEvent[];
}

export interface EventFilter {
  types: readonly string[];
  session?: string;
  // Exclusive lower bound on `ts`, an ISO timestamp as `toISOString` writes it.
  after?: string;
  // `payload.level`, for the types that carry one (`notify`); a row with no level is unaffected.
  level?: string;
  limit: number;
}

export interface EventLogOptions {
  db: DatabaseSync;
  now?: () => Date;
}

const defaultPageSize = 500;

const rowToEvent = (session: string, row: Record<string, unknown>): FluxEvent => {
  const payload: unknown = JSON.parse(String(row['payload']));
  const parent = row['parent'];
  const candidate: unknown = {
    seq: row['seq'],
    ts: row['ts'],
    session,
    type: row['type'],
    payload,
    ...(typeof parent === 'string' ? { parent } : {}),
  };
  if (!fluxEvent.is(candidate)) {
    throw new DaemonError('internal', `stored event ${String(row['seq'])} is invalid`);
  }
  return candidate;
};

const newestOfType = (db: DatabaseSync): EventLog['lastOfType'] => {
  const newest = db.prepare(
    'SELECT seq, ts, type, payload, parent FROM events WHERE session = ? AND type = ? ORDER BY seq DESC LIMIT 1',
  );
  return (session, type) => {
    const row = newest.get(session, type);
    return row === undefined ? null : rowToEvent(session, row);
  };
};

// One indexed query per type (the `events_type_ts` index, open-database.ts), each walking that
// type's rows newest first and stopping at `limit`, then merged: no session's whole history is
// read, and no sort runs over every matching row. Ties on `ts` break on session then seq, the
// index's own order, so a session's events keep their log order.
// Code-unit order, as SQLite's BINARY collation compares, not the locale's.
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const later = (a: FluxEvent, b: FluxEvent): number =>
  order(b.ts, a.ts) || order(b.session, a.session) || b.seq - a.seq;

const newestOfTypes = (db: DatabaseSync): EventLog['newest'] => {
  const byType = db.prepare(
    "SELECT session, seq, ts, type, payload, parent FROM events WHERE type = :type AND ts > :after AND (:session IS NULL OR session = :session) AND (:level IS NULL OR json_extract(payload, '$.level') IS NULL OR json_extract(payload, '$.level') = :level) AND parent IS NULL ORDER BY ts DESC, session DESC, seq DESC LIMIT :limit",
  );
  return ({ types, session, after, level, limit }) =>
    types
      .flatMap((type) =>
        byType
          .all({ type, after: after ?? '', session: session ?? null, level: level ?? null, limit })
          .map((row) => rowToEvent(String(row['session']), row)),
      )
      .toSorted(later)
      .slice(0, limit);
};

export const createEventLog = (options: EventLogOptions): EventLog => {
  const { db } = options;
  const now = options.now ?? ((): Date => new Date());
  const last = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE session = ?');
  const insert = db.prepare(
    'INSERT INTO events (session, seq, ts, type, payload, parent) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const page = db.prepare(
    'SELECT seq, ts, type, payload, parent FROM events WHERE session = ? AND seq > ? ORDER BY seq LIMIT ?',
  );

  const lastSeq = (session: string): number => {
    const row = last.get(session);
    return typeof row?.['seq'] === 'number' ? row['seq'] : 0;
  };

  const append = (session: string, input: EventInput): FluxEvent => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const seq = lastSeq(session) + 1;
      const ts = now().toISOString();
      const event: unknown = {
        seq,
        ts,
        session,
        type: input.type,
        payload: input.payload,
        ...(input.parent === undefined ? {} : { parent: input.parent }),
      };
      if (!fluxEvent.is(event)) {
        throw new DaemonError('internal', `payload for ${input.type} is invalid`);
      }
      insert.run(session, seq, ts, input.type, JSON.stringify(input.payload), input.parent ?? null);
      db.exec('COMMIT');
      return event;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const read = (session: string, since: number, limit = defaultPageSize): EventPage => {
    const rows = page.all(session, since, limit + 1);
    const events = rows.slice(0, limit).map((row) => rowToEvent(session, row));
    return { events, complete: rows.length <= limit };
  };

  return { append, read, lastSeq, lastOfType: newestOfType(db), newest: newestOfTypes(db) };
};
