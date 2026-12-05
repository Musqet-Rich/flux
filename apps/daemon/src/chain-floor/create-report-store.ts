import type { DatabaseSync } from 'node:sqlite';

// How a `chain` manager wants a child's turn reported (ADR 0042 § 6): `each` wakes it for every
// done, `batch` lets a `needs: none` done wait in a digest until the batch finishes. The open sets
// the opener's default for the child, keyed by both, so a re-parent leaves no stale default for the
// new manager; each send records the mode it carries, the default when it names none, so
// the router reads one row per write. A `batch` send also tags the child with the sender's
// current batch (§ 6's digest flush), which runs from one flush to the next: the seq of the
// sender's last wake (the `inbox` table's newest `wake_seq`), 0 before its first.

export type ReportMode = 'each' | 'batch';

export interface ReportSend {
  manager: string;
  report: ReportMode;
}

export interface ReportStore {
  // The default a chain manager's `flux_session_open` set for the child; undefined means `each`.
  defaultOf: (manager: string, session: string) => ReportMode | undefined;
  setDefault: (manager: string, session: string, report: ReportMode) => void;
  // A chain manager's send to `session`, keyed by the `msg.user` seq the send logged.
  recordSend: (session: string, seq: number, send: ReportSend) => void;
  sendOf: (session: string, seq: number) => ReportSend | undefined;
  // The batch `manager`'s latest `batch` send to `session` tagged it with; undefined for none.
  batchOf: (manager: string, session: string) => number | undefined;
  // The sessions whose latest send from `manager`, in any mode, was a `batch` one tagging them
  // with `batch`: a later `each` send takes a child out of its batch.
  batchChildren: (manager: string, batch: number) => string[];
}

const modeOf = (v: unknown): ReportMode | undefined =>
  v === 'each' || v === 'batch' ? v : undefined;

export const createReportStore = (db: DatabaseSync): ReportStore => {
  const statements = {
    defaultOf: db.prepare('SELECT report FROM report_defaults WHERE manager = ? AND session = ?'),
    setDefault: db.prepare(
      'INSERT INTO report_defaults (manager, session, report) VALUES (?, ?, ?) ' +
        'ON CONFLICT (manager, session) DO UPDATE SET report = excluded.report',
    ),
    recordSend: db.prepare(
      `INSERT OR REPLACE INTO report_sends (session, seq, manager, report, batch)
        VALUES ($session, $seq, $manager, $report, CASE WHEN $report = 'batch' THEN
        (SELECT COALESCE(MAX(wake_seq), 0) FROM inbox WHERE manager = $manager) END)`,
    ),
    batchOf: db.prepare(
      `SELECT COALESCE(batch, 0) AS batch FROM report_sends
        WHERE manager = ? AND session = ? AND report = 'batch' ORDER BY seq DESC LIMIT 1`,
    ),
    batchChildren: db.prepare(
      `SELECT session FROM report_sends r WHERE manager = $manager AND report = 'batch'
        AND COALESCE(batch, 0) = $batch AND seq = (SELECT MAX(seq) FROM report_sends
        WHERE session = r.session AND manager = r.manager)`,
    ),
    sendOf: db.prepare('SELECT manager, report FROM report_sends WHERE session = ? AND seq = ?'),
  };
  return {
    defaultOf: (manager, session) => modeOf(statements.defaultOf.get(manager, session)?.['report']),
    setDefault: (manager, session, report) => {
      statements.setDefault.run(manager, session, report);
    },
    recordSend: (session, seq, send) => {
      statements.recordSend.run({ session, seq, manager: send.manager, report: send.report });
    },
    batchOf: (manager, session) => {
      const batch = statements.batchOf.get(manager, session)?.['batch'];
      return typeof batch === 'number' ? batch : undefined;
    },
    batchChildren: (manager, batch) =>
      statements.batchChildren.all({ manager, batch }).map((row) => String(row['session'])),
    sendOf: (session, seq) => {
      const row = statements.sendOf.get(session, seq);
      const report = modeOf(row?.['report']);
      const manager = row?.['manager'];
      return report === undefined || typeof manager !== 'string' ? undefined : { manager, report };
    },
  };
};
