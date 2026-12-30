import type { StatementSync } from 'node:sqlite';

import { beside } from './beside.ts';
import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

// An entry that apps are given as it comes.
export interface Shown {
  text: string;
  kind: string;
  // Nothing also if a limited member had no business there.
  session: string | undefined;
}

const withReports = (file: LogFile, row: ReturnType<StatementSync['all']>[number]): Shown[] => {
  const one = stored.sound(row);
  const kind = String(row['kind']);
  const session = row['session'] === null ? undefined : String(row['session']);
  const reports = kind === 'queue' ? beside.reportsOf(file, one) : [];
  return [
    ...reports.map((report) => ({
      text: report.text,
      kind: report.kind,
      session: report.session,
    })),
    { text: one.text, kind, session },
  ];
};

// What a log has after this number, and up to another, that an app may see (1-log, 3.3): the same as a page and the
// values in force would give it. So no version that was replaced by now, nothing that a limited
// member may not write, and never what notifications are signed with and sent to. Before a wake go the
// reports that it names, though they have come before, as a page has them beside it.
export const shown = (file: LogFile, log: string, after: number, upTo: number): Shown[] =>
  file
    .sql(
      `SELECT log, seq, f.kind, f.session, text FROM d_facts AS f JOIN entries USING (log, seq)
       WHERE f.log = ? AND f.seq > ? AND f.seq <= ? AND substr(f.kind, 1, 5) <> 'push.' AND (
         (chat = 1 AND (f.session IS NOT NULL OR (counts = 1 AND known = 1)))
         OR EXISTS (SELECT 1 FROM d_in_force AS v
           WHERE v.key = f.key AND v.log = f.log AND v.seq = f.seq)
       ) ORDER BY f.seq`,
    )
    .all(log, after, upTo)
    .flatMap((row) => withReports(file, row));
