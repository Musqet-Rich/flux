import type { DatabaseSync } from 'node:sqlite';

// Two flags per session the router keeps across a restart (ADR 0042 § 12), in `routing_marks`.
// `pending`: a question of the session's (a `blocked`, a `needs:` other than `none`, a trailing
// question) was routed, and no send or answer has reached it since, so its next one is a § 19
// repeat. `armed`: a `chain` manager's last turn that was not `operator`-only or `self` ended on a
// new question, so the next `done` note from an `operator`-only turn below it wakes it, once (§ 5).
// `relayed_by`: a field marshal's (or an orphan's) turn with `operator` provenance sent to the
// session, so that manager's next wake turn carrying an entry from its subtree is a relay (§ 13).
// `late_turn`: a `chain` manager's last judged turn for § 6's late completion (late-record.ts).
// `idle_pending`: a routed captain's late `idle` waiting (idle-watch.ts), `batch` or not.

export type Mark = 'pending' | 'armed';

export interface RoutingMarks {
  has: (session: string, mark: Mark) => boolean;
  set: (session: string, mark: Mark, on: boolean) => void;
  // The manager whose operator turn sent to the session, its relay not yet carried; null for none.
  relayOf: (session: string) => string | null;
  setRelay: (session: string, manager: string | null) => void;
  // The manager's late-completion record, as JSON; null for none. `lateSessions` lists those with
  // one.
  late: (session: string) => string | null;
  setLate: (session: string, json: string | null) => void;
  lateSessions: () => string[];
  // The session's waiting late `idle`: `each`, `batch`, or null for none. `idleSessions` lists
  // those with one.
  idlePending: (session: string) => 'each' | 'batch' | null;
  setIdlePending: (session: string, pending: 'each' | 'batch' | null) => void;
  idleSessions: () => string[];
  // Both flags go: the session was archived or unarchived, so nothing it asked is pending.
  forget: (session: string) => void;
}

const columns: Record<Mark, string> = { pending: 'question_pending', armed: 'done_armed' };

// § 22's waiting late `idle`, kept across a restart; clearing never makes a row.
const idleStatements = (
  db: DatabaseSync,
  set: ReturnType<DatabaseSync['prepare']>,
): Pick<RoutingMarks, 'idlePending' | 'setIdlePending' | 'idleSessions'> => {
  const read = db.prepare('SELECT idle_pending FROM routing_marks WHERE session = ?');
  const clear = db.prepare('UPDATE routing_marks SET idle_pending = NULL WHERE session = ?');
  const list = db.prepare(
    'SELECT session FROM routing_marks WHERE idle_pending IS NOT NULL ORDER BY session',
  );
  return {
    idlePending: (session) => {
      const v = read.get(session)?.['idle_pending'];
      if (v === 2) return 'batch';
      return v === 1 ? 'each' : null;
    },
    setIdlePending: (session, pending) => {
      if (pending === null) clear.run(session);
      else set.run(session, pending === 'batch' ? 2 : 1);
    },
    idleSessions: () => list.all().map((row) => String(row['session'])),
  };
};

export const createRoutingMarks = (db: DatabaseSync): RoutingMarks => {
  const read = db.prepare(
    'SELECT question_pending, done_armed FROM routing_marks WHERE session = ?',
  );
  const write = (column: string) =>
    db.prepare(
      `INSERT INTO routing_marks (session, ${column}) VALUES (?, ?)
        ON CONFLICT (session) DO UPDATE SET ${column} = excluded.${column}`,
    );
  const forget = db.prepare('DELETE FROM routing_marks WHERE session = ?');
  const relayOf = db.prepare('SELECT relayed_by FROM routing_marks WHERE session = ?');
  const relay = write('relayed_by');
  const writes = { pending: write(columns.pending), armed: write(columns.armed) };
  const late = db.prepare('SELECT late_turn FROM routing_marks WHERE session = ?');
  const setLate = write('late_turn');
  // Clearing never makes a row for a session that has none.
  const clearLate = db.prepare('UPDATE routing_marks SET late_turn = NULL WHERE session = ?');
  const idles = idleStatements(db, write('idle_pending'));
  const lateSessions = db.prepare(
    'SELECT session FROM routing_marks WHERE late_turn IS NOT NULL ORDER BY session',
  );
  return {
    has: (session, mark) => read.get(session)?.[columns[mark]] === 1,
    set: (session, mark, on) => {
      writes[mark].run(session, on ? 1 : 0);
    },
    relayOf: (session) => {
      const by = relayOf.get(session)?.['relayed_by'];
      return typeof by === 'string' ? by : null;
    },
    setRelay: (session, manager) => {
      relay.run(session, manager);
    },
    late: (session) => {
      const json = late.get(session)?.['late_turn'];
      return typeof json === 'string' ? json : null;
    },
    setLate: (session, json) => {
      if (json === null) clearLate.run(session);
      else setLate.run(session, json);
    },
    lateSessions: () => lateSessions.all().map((row) => String(row['session'])),
    ...idles,
    forget: (session) => {
      forget.run(session);
    },
  };
};
