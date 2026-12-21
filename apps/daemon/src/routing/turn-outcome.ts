import type { ReportFields } from '@flux/protocol';

import { entryText } from './entry-text.ts';
import type { TurnTally } from './turn-tally.ts';
import { wakeRule } from './wake-rule.ts';

// A finished turn as an entry's content, pure (ADR 0063 § 5). A crash is `crashed`, waking. A
// turn that called `flux_report` is judged by § 5.1's typed rule alone (wake-rule.ts): no text is
// read. A turn with no report is § 5.2's silence: a waking `stopped` with the reply's tail, once
// per turn, a `chain` manager's as a captain's. An older build's `notify` counts for nothing, so a
// turn from before the upgrade that only notified is silent.

export interface TurnOutcome {
  kind: string;
  waking: boolean;
  text: string;
  replySeq?: number;
  // The turn asked something: a `question`, a `blocked` or a need (§ 5.1).
  asked: 'new' | null;
  // The turn made a `flux_report`.
  reported: boolean;
}

// § 5.1: the deciding report's kind, waking by the table.
const typedOf = (
  reports: readonly [ReportFields, ...ReportFields[]],
  after: string,
  reply: Pick<TurnOutcome, 'replySeq'>,
): TurnOutcome => {
  const asks = reports.some((r) => wakeRule.entryKind(r) === 'needs' || r.kind === 'blocked');
  return {
    kind: wakeRule.entryKind(wakeRule.top(reports)),
    waking: reports.some((r) => wakeRule.wakes(r)),
    text: wakeRule.text(reports, after),
    asked: asks ? 'new' : null,
    reported: true,
    ...reply,
  };
};

const of = (t: TurnTally, crash: boolean): TurnOutcome => {
  const reply = t.reply === null ? {} : { replySeq: t.reply.seq };
  const reported = t.reports.length > 0;
  const stopped = entryText.stopped(t.reply?.text ?? '', []);
  if (crash) {
    return { kind: 'crashed', waking: true, text: stopped, asked: null, reported, ...reply };
  }
  const [first, ...rest] = t.reports;
  if (first !== undefined) return typedOf([first, ...rest], t.after, reply);
  return { kind: 'stopped', waking: true, text: stopped, asked: null, reported, ...reply };
};

export const turnOutcome: { of: typeof of } = { of };
