import type { DatabaseSync } from 'node:sqlite';

// What the router keeps per session across a restart (ADR 0042 § 12), in `routing_marks`.
// `armed`: a `chain` manager's last turn that was not `operator`-only or `self` asked something,
// so the next `done` note from an `operator`-only turn below it wakes it, once (§ 5).
// `relayed_by`: a field marshal's (or an orphan's) turn with `operator` provenance sent to the
// session, so that manager's next wake turn carrying an entry from its subtree is a relay (§ 13).
// An older build's `question_pending`, `late_turn` and `idle_pending` columns (§ 19's repeats,
// § 6's late completion, § 22's late `idle`) are no longer read or written (ADR 0063 § 5.2).

export type Mark = 'armed';

export interface RoutingMarks {
  has: (session: string, mark: Mark) => boolean;
  set: (session: string, mark: Mark, on: boolean) => void;
  // The manager whose operator turn sent to the session, its relay not yet carried; null for none.
  relayOf: (session: string) => string | null;
  setRelay: (session: string, manager: string | null) => void;
  // Every mark goes: the session was archived or unarchived.
  forget: (session: string) => void;
}

export const createRoutingMarks = (db: DatabaseSync): RoutingMarks => {
  const read = db.prepare('SELECT done_armed FROM routing_marks WHERE session = ?');
  const write = (column: string) =>
    db.prepare(
      `INSERT INTO routing_marks (session, ${column}) VALUES (?, ?)
        ON CONFLICT (session) DO UPDATE SET ${column} = excluded.${column}`,
    );
  const forget = db.prepare('DELETE FROM routing_marks WHERE session = ?');
  const relayOf = db.prepare('SELECT relayed_by FROM routing_marks WHERE session = ?');
  const relay = write('relayed_by');
  const armed = write('done_armed');
  return {
    has: (session) => read.get(session)?.['done_armed'] === 1,
    set: (session, _mark, on) => {
      armed.run(session, on ? 1 : 0);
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
