import type { DatabaseSync } from 'node:sqlite';

// Which `chain` manager sent each write (ADR 0042 § 5): every send by one records a row keyed by
// the `msg.user` seq it logged, so the router knows a turn's senders, and so whose inbox its
// outcome goes to, from one row per write. The `report: each | batch` modes these rows once
// carried are gone (ADR 0063 § 5.1: a report's typed fields alone decide a wake), and boot-time
// migration 4 drops their columns and the per-child defaults (run-migrations.ts).

export interface ReportSend {
  manager: string;
}

export interface ReportStore {
  // A chain manager's send to `session`, keyed by the `msg.user` seq the send logged.
  recordSend: (session: string, seq: number, send: ReportSend) => void;
  sendOf: (session: string, seq: number) => ReportSend | undefined;
}

export const createReportStore = (db: DatabaseSync): ReportStore => {
  const statements = {
    recordSend: db.prepare(
      'INSERT OR REPLACE INTO report_sends (session, seq, manager) VALUES (?, ?, ?)',
    ),
    sendOf: db.prepare('SELECT manager FROM report_sends WHERE session = ? AND seq = ?'),
  };
  return {
    recordSend: (session, seq, send) => {
      statements.recordSend.run(session, seq, send.manager);
    },
    sendOf: (session, seq) => {
      const manager = statements.sendOf.get(session, seq)?.['manager'];
      return typeof manager === 'string' ? { manager } : undefined;
    },
  };
};
