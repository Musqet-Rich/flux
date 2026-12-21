import type { ReportFields } from '@flux/protocol';

import type { TurnClass, TurnNotify } from './classify-turn.ts';
import { classifyTurn } from './classify-turn.ts';
import { entryText } from './entry-text.ts';
import { parseReport } from './parse-report.ts';
import type { RepeatInput } from './report-repeat.ts';
import type { TurnTally } from './turn-tally.ts';
import { wakeRule } from './wake-rule.ts';

// A finished turn as an entry's content, pure. A crash is `crashed`, waking. A turn that called
// `flux_report` is judged by ADR 0063 § 5.1's typed rule alone (wake-rule.ts): no text is read,
// no § 19 repeat or `report` mode applies, and the router's idle lane and late completion leave
// its verdict as it is (`typed`). A turn with no report but a `flux_notify` keeps ADR 0042's
// rules (classify-turn.ts) until that tool goes (ADR 0063 slice 9): `stopped` with no `done` or
// `blocked`, except a parseable `info` with exactly `needs: none`, which is digest progress (ADR
// 0047), each question judged by § 19's repeat rule (`Judge`, from the router's marks). A turn
// with neither is § 5.2's silence: a waking `stopped`, once.

export type Question = RepeatInput['question'];

export interface Judge {
  // Whether a question of this kind from the session is a § 19 repeat now.
  repeat: (question: Question) => boolean;
  // § 6's structural completion: a `chain` manager's turn that left its subtree quiet.
  completion: boolean;
  // The session waits on a PR (ADR 0058 § 5): a missing report, its quiet-subtree `stopped` and
  // its idle are digest (classify-turn.ts, manager-outcome.ts, route-drafts.ts).
  waiting?: boolean;
}

export interface TurnOutcome {
  kind: string;
  waking: boolean;
  text: string;
  replySeq?: number;
  // The turn's questions: some new one, only repeats, or none (§ 19).
  asked: 'new' | 'repeat' | null;
  // § 5's `stopped` before the router's manager rules: no `done`, `blocked` or `needs:`.
  stopped: boolean;
  // A real report: a `flux_report`, or a `done`, a `blocked` or a parseable `info` notify (an
  // unparseable one is still no report here).
  reported: boolean;
  // Decided by the typed rule (ADR 0063 § 5.1): nothing after it changes whether it wakes.
  typed?: boolean;
}

const kindOf = (c: TurnClass): string => {
  if (c.stopped) return c.kind === 'info' && !c.waking ? 'info' : 'stopped';
  return c.kind === 'repeat' ? 'needs' : c.kind;
};

const questionOf = (n: TurnNotify): Question | null => {
  if (n.level === 'blocked') return 'blocked';
  const report = parseReport(n.summary);
  return n.level === 'info' && report !== null && !report.needsNone ? 'needs' : null;
};

const classify = (t: TurnTally, wake: boolean, judge: Judge) => {
  const notifies = t.notifies.map((n) => {
    const question = questionOf({ ...n, repeat: false });
    return { ...n, repeat: question !== null && judge.repeat(question) };
  });
  const asks = notifies.filter((n) => questionOf(n) !== null).map((n) => n.repeat);
  const asked: TurnOutcome['asked'] = asks.includes(false)
    ? 'new'
    : asks.length > 0
      ? 'repeat'
      : null;
  const { completion } = judge;
  const waiting = judge.waiting === true;
  const c = classifyTurn({
    notifies,
    wake,
    completion,
    paused: t.paused,
    waiting,
  });
  return { c, asked };
};

const reportedOf = (t: TurnTally): boolean =>
  t.reports.length > 0 ||
  t.notifies.some((n) => n.level !== 'info' || parseReport(n.summary) !== null);

// § 5.1: the deciding report's kind, waking by the table; a question or a need is a new one.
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
    stopped: false,
    reported: true,
    typed: true,
    ...reply,
  };
};

const of = (t: TurnTally, wake: boolean, crash: boolean, judge: Judge): TurnOutcome => {
  const reply = t.reply === null ? {} : { replySeq: t.reply.seq };
  const summaries = t.notifies.map((n) => n.summary);
  const reported = reportedOf(t);
  if (crash) {
    const text = entryText.stopped(t.reply?.text ?? '', summaries);
    return { kind: 'crashed', waking: true, text, asked: null, stopped: false, reported, ...reply };
  }
  const [first, ...rest] = t.reports;
  if (first !== undefined) return typedOf([first, ...rest], t.after, reply);
  const { c, asked } = classify(t, wake, judge);
  const kind = kindOf(c);
  const text =
    kind === 'stopped'
      ? entryText.stopped(t.reply?.text ?? '', summaries)
      : entryText.report(summaries, c.deciding, t.after);
  return { kind, waking: c.waking, text, asked, stopped: c.stopped, reported, ...reply };
};

export const turnOutcome: { of: typeof of } = { of };
