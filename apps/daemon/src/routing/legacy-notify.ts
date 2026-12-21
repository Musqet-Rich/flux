import { entryText } from './entry-text.ts';
import { parseReport } from './parse-report.ts';
import type { TurnOutcome } from './turn-outcome.ts';
import type { TurnTally } from './turn-tally.ts';

// The phone rule's view of a turn that called an older build's `flux_notify` (ADR 0063 slice 9),
// pure. Routing reads only `flux_report` (turn-outcome.ts), so such a turn routes as silent; the
// phone rule (marshal-phone.ts) keeps its old reading of the notifies until ADR 0063 slice 14
// rewrites it: a `done`, a `blocked` or a parseable `info` is a report, a `blocked` or a need a
// question, and the summaries are the text.

const asks = (level: string, summary: string): boolean => {
  if (level === 'blocked') return true;
  const report = parseReport(summary);
  return report !== null && !report.needsNone;
};

const of = (outcome: TurnOutcome | undefined, t: TurnTally): TurnOutcome | undefined => {
  if (outcome === undefined || outcome.reported || t.notifies.length === 0) return outcome;
  const summaries = t.notifies.map((n) => n.summary);
  const reported = t.notifies.some((n) => n.level !== 'info' || parseReport(n.summary) !== null);
  const asked = t.notifies.some((n) => asks(n.level, n.summary)) ? ('new' as const) : null;
  const text = reported
    ? entryText.report(summaries, summaries.length - 1, t.after)
    : entryText.stopped(t.reply?.text ?? '', summaries);
  return { ...outcome, reported, asked, text };
};

export const legacyNotify: { of: typeof of } = { of };
