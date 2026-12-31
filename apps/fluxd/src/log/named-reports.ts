import type { KnownEntry } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import type { Place } from './place.ts';

export type { Place };

// Which reports there are, and which of them the items of a queue name as given: so nobody has to read
// all of both to know what a manager has not had yet (6-director, 2).
export interface NamedReports {
  add: (entry: KnownEntry, key: string | null) => void;
  forget: (place: Place) => void;
  // Where the reports of these sessions are that none of these managers was given yet, the oldest first.
  waiting: (managers: readonly string[], sessions: readonly string[]) => Place[];
}

// What an entry names: a report itself, an item what its agent was given with it.
const namesOf = (entry: KnownEntry): { id: string; upTo: boolean }[] => {
  if (entry.kind === 'report') return [{ id: entry.body.id, upTo: false }];
  if (entry.kind !== 'queue' || entry.body.status !== 'given') return [];
  return (entry.body.reports ?? []).map(({ id, upTo }) => ({ id, upTo: upTo === true }));
};

// One that is named "up to and including" has dealt with the earlier ones of its session as well. Nearly
// all are named, so the order of a report is looked up only for what is left then. The `+` takes the type off
// `given.id`: compared as TEXT, SQLite would read all reports instead of taking the index of their ids.
const notGiven = `
  WITH given AS MATERIALIZED (
    SELECT r.id, max(r.part) AS part FROM json_each(?1) AS m
    CROSS JOIN d_in_force AS i ON i.kind = 'queue' AND i.session = m.value
    CROSS JOIN d_reports AS r ON r.log = i.log AND r.seq = i.seq AND r.part < 2
    GROUP BY r.id
  ),
  ends AS MATERIALIZED (
    SELECT f.session, f.term, f.stamp, f.log, f.seq FROM given
    CROSS JOIN d_in_force AS i ON i.kind = 'report' AND json_extract(i.key, '$[2]') = +given.id
    CROSS JOIN d_facts AS f ON f.log = i.log AND f.seq = i.seq
    WHERE given.part = 1
  ),
  unnamed AS MATERIALIZED (
    SELECT r.key, r.log, r.seq FROM json_each(?2) AS asked
    CROSS JOIN d_reports AS r ON r.session = asked.value AND r.part = 0
    WHERE r.id NOT IN (SELECT id FROM given)
  )
  SELECT f.log, f.seq FROM unnamed AS r
  CROSS JOIN d_in_force AS i ON i.key = r.key AND i.log = r.log AND i.seq = r.seq
  CROSS JOIN d_facts AS f ON f.log = r.log AND f.seq = r.seq
  WHERE NOT EXISTS (
    SELECT 1 FROM ends WHERE ends.session = f.session
    AND (ends.term, ends.stamp, ends.log, ends.seq) > (f.term, f.stamp, f.log, f.seq)
  )
  ORDER BY f.stamp, f.log, f.seq`;

export const namedReports = ({ sql }: LogFile): NamedReports => ({
  add: (entry, key) => {
    const of = entry.kind === 'report' ? (entry.session ?? null) : null;
    for (const { id, upTo } of namesOf(entry)) {
      sql('INSERT OR IGNORE INTO d_reports VALUES (?, ?, ?, ?, ?, ?)').run(
        entry.log,
        entry.seq,
        id,
        upTo ? 1 : 0,
        key,
        of,
      );
    }
  },

  forget: ({ log, seq }) => {
    sql('DELETE FROM d_reports WHERE log = ? AND seq = ?').run(log, seq);
  },

  waiting: (managers, sessions) =>
    sql(notGiven)
      .all(JSON.stringify(managers), JSON.stringify(sessions))
      .map((row) => ({ log: String(row['log']), seq: Number(row['seq']) })),
});
