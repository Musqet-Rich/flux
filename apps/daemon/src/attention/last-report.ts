import type { KnownEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { clipLine } from '../clip-line.ts';
import { parseReport } from '../routing/parse-report.ts';

// Each session's last report, with a kind (ADR 0046 § 2), so `flux_read` with no target can say
// what every session last reported without a read per session. It comes from the session's own
// top-level events only, since a subagent's are the agent's work, not its outcomes: a `report`
// (ADR 0063 § 4) is its own kind, kept whole as `status / needs: … / next: …`; a `notify` at
// `done` or `blocked` is that kind, any other `notify` is `progress`, and an `ask` is `question`.
// Kept on the session row for every session, chain or not, so it survives a restart; the tree
// rows' `last_status` (§ 17) stays as it is beside it.

export type ReportKind = 'done' | 'blocked' | 'question' | 'progress';

export interface LastReport {
  kind: ReportKind;
  summary: string;
  seq: number;
  // The event's own time (ISO).
  at: string;
}

export interface LastReports {
  // Records the event when it is a report; anything else writes nothing.
  fold: (event: KnownEvent) => void;
  // Null for a session that has never reported (or is unknown).
  get: (session: string) => LastReport | null;
}

// A report's `status:` line when it parses (routing/parse-report.ts), else its first line, so a
// free-form summary still says something on one line.
const summaryOf = (text: string): string => {
  const report = parseReport(text);
  const line = report === null ? (text.trim().split('\n')[0] ?? '') : report.status;
  return clipLine(line.trim());
};

const kinds: ReadonlySet<unknown> = new Set(['done', 'blocked', 'question', 'progress']);
const isKind = (v: unknown): v is ReportKind => kinds.has(v);

const of = (event: KnownEvent): Pick<LastReport, 'kind' | 'summary'> | null => {
  if (event.parent !== undefined) return null;
  if (event.type === 'report') {
    const { kind, status, needs, next } = event.payload;
    // A kind a later box adds reads as progress rather than hiding the report.
    const summary = `${status} / needs: ${needs} / next: ${next}`;
    return { kind: isKind(kind) ? kind : 'progress', summary };
  }
  if (event.type === 'ask') return { kind: 'question', summary: summaryOf(event.payload.question) };
  if (event.type !== 'notify') return null;
  const { level, summary } = event.payload;
  return { kind: level === 'info' ? 'progress' : level, summary: summaryOf(summary) };
};

const rowOf = (row: Record<string, unknown> | undefined): LastReport | null => {
  if (row === undefined) return null;
  const { report_kind: kind, report_summary: summary, report_seq: seq, report_at: at } = row;
  if (!isKind(kind) || typeof summary !== 'string' || typeof seq !== 'number') return null;
  return typeof at === 'string' ? { kind, summary, seq, at } : null;
};

const store = (db: DatabaseSync): LastReports => {
  const write = db.prepare(
    `UPDATE sessions SET report_kind = ?, report_summary = ?, report_seq = ?, report_at = ?
      WHERE session = ?`,
  );
  const read = db.prepare(
    'SELECT report_kind, report_summary, report_seq, report_at FROM sessions WHERE session = ?',
  );
  return {
    fold: (event) => {
      const report = of(event);
      if (report !== null)
        write.run(report.kind, report.summary, event.seq, event.ts, event.session);
    },
    get: (session) => rowOf(read.get(session)),
  };
};

// One value export per file (engineering.md § Code style).
export const lastReport: { of: typeof of; store: typeof store } = { of, store };
