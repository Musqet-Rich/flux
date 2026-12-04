import type { DatabaseSync } from 'node:sqlite';

// How a `chain` manager wants a child's turn reported (ADR 0042 § 6): `each` wakes it for every
// done, `batch` lets a `needs: none` done wait in a digest until the batch finishes. The open sets
// the opener's default for the child, keyed by both, so a re-parent leaves no stale default for the
// new manager; each send records the mode it carries, the default when it names none, so
// the router (a later slice) reads one row per write. Nothing reads these yet.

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
      'INSERT OR REPLACE INTO report_sends (session, seq, manager, report) VALUES (?, ?, ?, ?)',
    ),
    sendOf: db.prepare('SELECT manager, report FROM report_sends WHERE session = ? AND seq = ?'),
  };
  return {
    defaultOf: (manager, session) => modeOf(statements.defaultOf.get(manager, session)?.['report']),
    setDefault: (manager, session, report) => {
      statements.setDefault.run(manager, session, report);
    },
    recordSend: (session, seq, send) => {
      statements.recordSend.run(session, seq, send.manager, send.report);
    },
    sendOf: (session, seq) => {
      const row = statements.sendOf.get(session, seq);
      const report = modeOf(row?.['report']);
      const manager = row?.['manager'];
      return report === undefined || typeof manager !== 'string' ? undefined : { manager, report };
    },
  };
};
