import type { KnownEntry } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import type { Place } from './place.ts';
import type { Chosen } from './versions.ts';

export type { Place };

// Which reports there are, and which of them the items of a queue name as given: so nobody has to read
// all of both to know what a manager has not had yet (6-director, 2).
//
// What is still waiting is kept in memory for each manager that is asked about, by the session that wrote it.
// It is worked out from the tables once for each session, and again when a report of it came, or when that
// manager was given one or gave it back. Nobody may ask within a step that writes, as one that is undone
// would leave behind what it wrote.
export interface NamedReports {
  add: (entry: KnownEntry, key: string | null) => void;
  forget: (place: Place) => void;
  // The version in force of a value may be another now.
  chosen: (one: Chosen) => void;
  // All of it is worked out anew.
  clear: () => void;
  // Where the reports of these sessions are that none of these managers was given yet, the oldest first.
  waiting: (managers: readonly string[], sessions: readonly string[]) => Place[];
}

interface Waiting extends Place {
  readonly stamp: number;
}

interface Kept {
  readonly managers: ReadonlySet<string | null>;
  // Of each session that was asked about, and none is an answer too.
  readonly of: Map<string, readonly Waiting[]>;
}

// What an entry names: a report itself, an item what its agent was given with it.
const namesOf = (entry: KnownEntry): { id: string; upTo: boolean }[] => {
  if (entry.kind === 'report') return [{ id: entry.body.id, upTo: false }];
  if (entry.kind !== 'queue' || entry.body.status !== 'given') return [];
  return (entry.body.reports ?? []).map(({ id, upTo }) => ({ id, upTo: upTo === true }));
};

// One that is named "up to and including" has dealt with the earlier ones of its session as well. An item
// that names a report has no session in this table, so the index finds those that name one by its id.
const notGiven = `
  WITH reports AS MATERIALIZED (
    SELECT f.session, f.term, f.stamp, f.log, f.seq, (
      SELECT max(named.part) FROM d_reports AS named
      CROSS JOIN d_in_force AS item ON item.key = named.key
      AND item.log = named.log AND item.seq = named.seq
      WHERE named.session IS NULL AND named.part IN (0, 1) AND named.id = r.id
      AND item.session IN (SELECT value FROM json_each(?1))
    ) AS part
    FROM json_each(?2) AS asked
    CROSS JOIN d_reports AS r ON r.session = asked.value AND r.part = 0
    CROSS JOIN d_in_force AS i ON i.key = r.key AND i.log = r.log AND i.seq = r.seq
    CROSS JOIN d_facts AS f ON f.log = r.log AND f.seq = r.seq
  )
  SELECT session, stamp, log, seq FROM reports AS r
  WHERE part IS NULL AND NOT EXISTS (
    SELECT 1 FROM reports AS later WHERE later.part = 1 AND later.session = r.session
    AND (later.term, later.stamp, later.log, later.seq) > (r.term, r.stamp, r.log, r.seq)
  )`;

// The sessions of the reports that the item at this place names.
const ofNamed = `
  SELECT i.session FROM d_reports AS named
  CROSS JOIN d_in_force AS i ON i.kind = 'report' AND json_extract(i.key, '$[2]') = +named.id
  WHERE named.log = ? AND named.seq = ? AND named.part < 2`;

const oldestFirst = (a: Waiting, b: Waiting): number => {
  if (a.stamp !== b.stamp) return a.stamp - b.stamp;
  if (a.log !== b.log) return a.log < b.log ? -1 : 1;
  return a.seq - b.seq;
};

const read = (
  { sql }: LogFile,
  managers: readonly string[],
  sessions: readonly string[],
): Map<string, Waiting[]> => {
  const all = new Map(sessions.map((one): [string, Waiting[]] => [one, []]));
  const rows = sql(notGiven).all(JSON.stringify(managers), JSON.stringify(sessions));
  for (const { session, stamp, log, seq } of rows) {
    all.get(String(session))?.push({ stamp: Number(stamp), log: String(log), seq: Number(seq) });
  }
  return all;
};

const add = ({ sql }: LogFile, entry: KnownEntry, key: string | null): void => {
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
};

export const namedReports = (file: LogFile): NamedReports => {
  const { sql } = file;
  // By the managers.
  const kept = new Map<string, Kept>();
  const drop = (sessions: readonly unknown[], isOf: (one: Kept) => boolean): void => {
    for (const one of kept.values()) {
      if (isOf(one)) for (const session of sessions) one.of.delete(String(session));
    }
  };
  return {
    add: (entry, key) => {
      add(file, entry, key);
    },

    // Rare, and what this one named is not known any more.
    forget: ({ log, seq }) => {
      kept.clear();
      sql('DELETE FROM d_reports WHERE log = ? AND seq = ?').run(log, seq);
    },

    chosen: ({ kind, session, places }) => {
      if (kind === 'report') drop([session], () => true);
      if (kind !== 'queue' || kept.size === 0) return;
      const of = places.flatMap(({ log, seq }) => sql(ofNamed).all(log, seq));
      drop(
        of.map((row) => row['session']),
        ({ managers }) => managers.has(session),
      );
    },

    clear: () => {
      kept.clear();
    },

    waiting: (managers, sessions) => {
      const name = JSON.stringify(managers);
      const one: Kept = kept.get(name) ?? { managers: new Set(managers), of: new Map() };
      const missing = sessions.filter((session) => !one.of.has(session));
      if (missing.length > 0) {
        for (const [session, waits] of read(file, managers, missing)) one.of.set(session, waits);
        // Only now, as reading may meet something damaged, and then all is worked out anew.
        kept.set(name, one);
      }
      return sessions
        .flatMap((session) => one.of.get(session) ?? [])
        .toSorted(oldestFirst)
        .map(({ log, seq }) => ({ log, seq }));
    },
  };
};
