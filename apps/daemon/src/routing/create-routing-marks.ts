import type { DatabaseSync } from 'node:sqlite';

// Two flags per session the router keeps across a restart (ADR 0042 § 12), in `routing_marks`.
// `pending`: a question of the session's (a `blocked`, a `needs:` other than `none`, a trailing
// question) was routed, and no send or answer has reached it since, so its next one is a § 19
// repeat. `armed`: a `chain` manager's last turn that was not `operator`-only or `self` ended on a
// new question, so the next `done` note from an `operator`-only turn below it wakes it, once (§ 5).
// `relayed_by`: a field marshal's (or an orphan's) turn with `operator` provenance sent to the
// session, so that manager's next wake turn carrying an entry from its subtree is a relay (§ 13).

export type Mark = 'pending' | 'armed';

export interface RoutingMarks {
  has: (session: string, mark: Mark) => boolean;
  set: (session: string, mark: Mark, on: boolean) => void;
  // The manager whose operator turn sent to the session, its relay not yet carried; null for none.
  relayOf: (session: string) => string | null;
  setRelay: (session: string, manager: string | null) => void;
  // Both flags go: the session was archived or unarchived, so nothing it asked is pending.
  forget: (session: string) => void;
}

const columns: Record<Mark, string> = { pending: 'question_pending', armed: 'done_armed' };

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
    forget: (session) => {
      forget.run(session);
    },
  };
};
