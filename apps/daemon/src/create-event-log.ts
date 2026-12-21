import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { atomically } from './atomically.ts';
import { DaemonError } from './daemon-error.ts';
import { eventsReadSql } from './events-read-sql.ts';
import { laterEvent } from './later-event.ts';
import { prPollerSql } from './pr-poller-sql.ts';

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
  // The `pr.published` and `pr.changed` events of one session, or of every session, in log order
  // (by session, then seq): what the PR poller (ADR 0045) reads to learn the sessions' PRs and
  // what it already logged about them, through its partial index (pr-poller-sql.ts).
  prHistory: (session?: string) => FluxEvent[];
  // The newest top-level events (no subagent's) of the given types, across every session or one,
  // newest first: what a manager's `flux_read` with `full` reads (manager-events.ts).
  newest: (filter: EventFilter) => FluxEvent[];
  // A session's top-level events of the given types after `since`, oldest first: what the report
  // gate reads of the running turn (report-gate/check-stop.ts), without loading the rest.
  typedSince: (session: string, since: number, types: readonly string[]) => FluxEvent[];
}

export interface EventFilter {
  // Only these are indexed for it (events-read-sql.ts).
  types: readonly ('report' | 'notify' | 'msg.assistant' | 'session.state')[];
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

// Prepared at first use: the queries name the partial index, which openDatabase creates and a
// bare test schema need not have.
const prHistory = (db: DatabaseSync): EventLog['prHistory'] => {
  let fleet: ReturnType<DatabaseSync['prepare']> | null = null;
  let one: ReturnType<DatabaseSync['prepare']> | null = null;
  return (session) => {
    fleet ??= db.prepare(prPollerSql.fleet);
    one ??= db.prepare(prPollerSql.session);
    const rows = session === undefined ? fleet.all() : one.all({ session });
    return rows.map((row) => rowToEvent(String(row['session']), row));
  };
};

// One indexed query per type (events-read-sql.ts), each stopping at `limit`, then merged: no
// session's whole history is read, and no sort runs over every matching row.
const newestOfTypes = (db: DatabaseSync): EventLog['newest'] => {
  const fleet = db.prepare(eventsReadSql.fleet);
  const one = db.prepare(eventsReadSql.session);
  return ({ types, session, after, level, limit }) =>
    types
      .flatMap((type) => {
        const params = { type, after: after ?? '', level: level ?? null, limit };
        const rows = session === undefined ? fleet.all(params) : one.all({ ...params, session });
        return rows.map((row) => rowToEvent(String(row['session']), row));
      })
      .toSorted(laterEvent)
      .slice(0, limit);
};

// The reads past one page: by type, across sessions or within one.
const readers = (
  db: DatabaseSync,
): Pick<EventLog, 'lastOfType' | 'prHistory' | 'newest' | 'typedSince'> => ({
  lastOfType: newestOfType(db),
  prHistory: prHistory(db),
  newest: newestOfTypes(db),
  typedSince: typedAfter(db),
});

const typedAfter = (db: DatabaseSync): EventLog['typedSince'] => {
  const typed = db.prepare(
    'SELECT seq, ts, type, payload, parent FROM events WHERE session = ? AND seq > ? AND parent IS NULL AND type IN (SELECT value FROM json_each(?)) ORDER BY seq',
  );
  return (session, since, types) =>
    typed.all(session, since, JSON.stringify(types)).map((row) => rowToEvent(session, row));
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

  const append = (session: string, input: EventInput): FluxEvent =>
    atomically(db, () => {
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
      return event;
    });

  const read = (session: string, since: number, limit = defaultPageSize): EventPage => {
    const rows = page.all(session, since, limit + 1);
    const events = rows.slice(0, limit).map((row) => rowToEvent(session, row));
    return { events, complete: rows.length <= limit };
  };

  return { append, read, lastSeq, ...readers(db) };
};
