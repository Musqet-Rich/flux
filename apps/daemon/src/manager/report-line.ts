import { wholeLine } from './whole-line.ts';

// A session's last report (ADR 0046 § 2) as `flux_read` with no target prints it
// (render-fleet.ts), `last: done 12m ago: PR #210 merged`, in full (ADR 0063 § 2): a `report`'s
// summary is stored whole and shown on one line (whole-line.ts); an older `notify` one was already
// cut to a line when stored. Null for a report whose time does not parse. A question
// with no ask still open is settled (answered, timed out or ended), so it says so rather than
// reading as a session still waiting.

export interface ShownReport {
  kind: string;
  summary: string;
  at: string;
}

// How long ago, as format-renewal.ts says how long until: `12m`, `2h10m` (`3h` on the hour), `2d`.
const ago = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  if (minutes < 60) return `${String(minutes)}m`;
  if (minutes >= 24 * 60) return `${String(Math.floor(minutes / (24 * 60)))}d`;
  const rest = minutes % 60;
  return `${String(Math.floor(minutes / 60))}h${rest === 0 ? '' : `${String(rest)}m`}`;
};

export const reportLine = (report: ShownReport, asking: boolean, now: number): string | null => {
  if (Number.isNaN(Date.parse(report.at))) return null;
  const kind = report.kind === 'question' && !asking ? 'question (settled)' : report.kind;
  return `last: ${kind} ${ago(report.at, now)} ago: ${wholeLine(report.summary)}`;
};
