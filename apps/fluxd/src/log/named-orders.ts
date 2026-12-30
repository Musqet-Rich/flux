import type { KnownEntry } from '@flux/protocol';

import type { LogFile } from './log-file.ts';

// Which orders sessions gave, and which of them the items of a queue name: so nobody has to read all of
// these to know what a manager has yet to hear (6-director, 2). They stand in the table of the reports, as
// parts of their own, and `d_about` knows which came to nothing. `namedReports` forgets them as well.
export interface NamedOrders {
  add: (entry: KnownEntry) => void;
  // The ids of those by this manager that came to nothing, and that no item given to it names. Whether
  // the result counts is for the caller to see.
  waiting: (manager: string) => string[];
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

export const namedOrders = ({ sql }: LogFile): NamedOrders => ({
  add: (entry) => {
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
  },

  waiting: (manager) =>
    sql(notTold)
      .all(manager)
      .map(({ id }) => String(id)),
});
