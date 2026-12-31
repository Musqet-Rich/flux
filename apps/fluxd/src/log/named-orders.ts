import type { KnownEntry } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import type { Chosen } from './versions.ts';

// Which orders sessions gave, and which of them the items of a queue name: so nobody has to read all of
// these to know what a manager has yet to hear (6-director, 2). They stand in the table of the reports, as
// parts of their own, and `d_about` knows which came to nothing. `namedReports` forgets them as well.
//
// What each manager has yet to hear is kept in memory, until something came that may change it. Nobody may ask
// within a step that writes, as one that is undone would leave behind what it wrote.
export interface NamedOrders {
  // `d_about` knows of it already.
  add: (entry: KnownEntry) => void;
  // The version in force of a value may be another now.
  chosen: (one: Chosen) => void;
  // All of it is worked out anew, or some of it is gone.
  clear: () => void;
  // The ids of those by this manager that came to nothing, and that no item given to it names. Whether
  // the result counts is for the caller to see.
  waiting: (manager: string) => readonly string[];
}

const by = 'session:';

const [asked, told] = [2, 3];

// What an entry says of orders, and of which manager.
const saidIn = (entry: KnownEntry): { part: number; session: string | null; ids: string[] } => {
  if (entry.kind === 'command' && entry.body.by.startsWith(by)) {
    return { part: asked, session: entry.body.by.slice(by.length), ids: [entry.body.id] };
  }
  const orders = entry.kind === 'queue' && entry.body.status === 'given' ? entry.body.orders : [];
  return { part: told, session: entry.session ?? null, ids: (orders ?? []).map(({ id }) => id) };
};

const notTold = `
  SELECT DISTINCT asked.id FROM d_reports AS asked
  CROSS JOIN d_about AS result ON result.id = asked.id AND result.ended = 2
  WHERE asked.session = ?1 AND asked.part = ${asked} AND asked.id NOT IN (
    SELECT told.id FROM d_reports AS told
    CROSS JOIN d_facts AS t ON t.log = told.log AND t.seq = told.seq
    CROSS JOIN d_in_force AS i ON i.key = t.key AND i.log = t.log AND i.seq = t.seq
    WHERE told.session = ?1 AND told.part = ${told}
  )`;

const add = ({ sql }: LogFile, entry: KnownEntry): void => {
  const { part, session, ids } = saidIn(entry);
  for (const id of ids) {
    sql('INSERT OR IGNORE INTO d_reports VALUES (?, ?, ?, ?, NULL, ?)').run(
      entry.log,
      entry.seq,
      id,
      part,
      session,
    );
  }
};

const isEnded = 'SELECT 1 FROM d_about WHERE id = ? AND ended = 2';
const isTold = `SELECT 1 FROM d_reports WHERE log = ? AND seq = ? AND part = ${told}`;

export const namedOrders = (file: LogFile): NamedOrders => {
  const { sql } = file;
  // By the manager.
  const kept = new Map<string | null, readonly string[]>();
  return {
    add: (entry) => {
      add(file, entry);
      if (kept.size === 0) return;
      // One that came to nothing is rare, and nothing here says whose it was.
      const isEnd =
        entry.kind === 'command.result' &&
        (entry.body.state === 'refused' || entry.body.state === 'failed');
      // Mostly an order comes before its end.
      const isLate = entry.kind === 'command' && sql(isEnded).get(entry.body.id) !== undefined;
      if (isEnd || isLate) kept.clear();
    },

    chosen: ({ kind, session, places }) => {
      if (kind !== 'queue' || !kept.has(session)) return;
      if (places.some(({ log, seq }) => sql(isTold).get(log, seq))) kept.delete(session);
    },

    clear: () => {
      kept.clear();
    },

    waiting: (manager) => {
      const known = kept.get(manager);
      if (known) return known;
      const all = sql(notTold)
        .all(manager)
        .map(({ id }) => String(id));
      kept.set(manager, all);
      return all;
    },
  };
};
