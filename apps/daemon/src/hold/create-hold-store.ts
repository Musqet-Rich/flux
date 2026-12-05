import type { DatabaseSync } from 'node:sqlite';

import { atomically } from '../atomically.ts';

// The operator holds (ADR 0042 § 5) as rows, kept across a restart (§ 12): `operator_holds` per
// held session, and `hold_owed`, the managers its end must note (refused during it, or whose work
// the operator interrupted). Times are epoch milliseconds.

export type HoldKind = 'send' | 'interrupt';

export interface Hold {
  session: string;
  kind: HoldKind;
  startedAt: number;
  // When a send hold lapses; null while the operator's turn runs, and for an interrupt hold.
  endsAt: number | null;
  // The operator's last message to the session, which the end's notes carry.
  message: string | null;
  reminded: boolean;
}

export interface HoldStore {
  get: (session: string) => Hold | null;
  all: () => Hold[];
  // Writes the hold, keeping the managers already owed a note.
  put: (hold: Hold) => void;
  owe: (session: string, manager: string) => void;
  // Removes the hold, returning it and the managers owed a note; null when there was none.
  take: (session: string) => { hold: Hold; owed: string[] } | null;
}

const kindOf = (v: unknown): HoldKind => (v === 'interrupt' ? 'interrupt' : 'send');

const holdOf = (row: Record<string, unknown>): Hold => ({
  session: String(row['session']),
  kind: kindOf(row['kind']),
  startedAt: Number(row['started_at']),
  endsAt: typeof row['ends_at'] === 'number' ? row['ends_at'] : null,
  message: typeof row['message'] === 'string' ? row['message'] : null,
  reminded: row['reminded'] === 1,
});

export const createHoldStore = (db: DatabaseSync): HoldStore => {
  const get = db.prepare('SELECT * FROM operator_holds WHERE session = ?');
  const all = db.prepare('SELECT * FROM operator_holds');
  const put = db.prepare(
    `INSERT OR REPLACE INTO operator_holds (session, kind, started_at, ends_at, message, reminded)
      VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const owe = db.prepare('INSERT OR IGNORE INTO hold_owed (session, manager) VALUES (?, ?)');
  const owed = db.prepare('SELECT manager FROM hold_owed WHERE session = ? ORDER BY rowid');
  const drop = db.prepare('DELETE FROM operator_holds WHERE session = ?');
  const clear = db.prepare('DELETE FROM hold_owed WHERE session = ?');
  const read = (session: string): Hold | null => {
    const row = get.get(session);
    return row === undefined ? null : holdOf(row);
  };
  return {
    get: read,
    all: () => all.all().map((row) => holdOf(row)),
    put: (h) => {
      put.run(h.session, h.kind, h.startedAt, h.endsAt, h.message, h.reminded ? 1 : 0);
    },
    owe: (session, manager) => {
      owe.run(session, manager);
    },
    take: (session) =>
      atomically(db, () => {
        const hold = read(session);
        if (hold === null) return null;
        const managers = owed.all(session).map((row) => String(row['manager']));
        drop.run(session);
        clear.run(session);
        return { hold, owed: managers };
      }),
  };
};
