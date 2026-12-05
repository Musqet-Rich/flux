import type { ReportMode, TurnClass, TurnNotify } from './classify-turn.ts';
import { classifyTurn } from './classify-turn.ts';
import { entryText } from './entry-text.ts';
import { parseReport } from './parse-report.ts';
import type { RepeatInput } from './report-repeat.ts';
import { trailingQuestion } from './trailing-question.ts';
import type { TurnTally } from './turn-tally.ts';

// A finished turn as an entry's content (ADR 0042 §§ 5, 6, 19), pure. A crash is `crashed`,
// waking. Otherwise the turn is classified (classify-turn.ts) with its sender's `report` mode:
// `stopped` with no `done` or `blocked`, except a parseable `info` with exactly `needs: none`,
// which is digest progress (ADR 0047).
// Each question is judged by § 19's repeat rule (`Judge`, from the router's marks).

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
  // A real report: a `done`, a `blocked` or a parseable `info` (any notify passes the § 19 gate,
  // ADR 0055, but an unparseable one is still no report here).
  reported: boolean;
}

// A new trailing question stays `needs` (waking), where § 19 calls it a waking `stopped`.
const kindOf = (c: TurnClass): string => {
  if (c.stopped) return c.kind === 'info' && !c.waking ? 'info' : 'stopped';
  return c.kind === 'repeat' ? 'needs' : c.kind;
};

const questionOf = (n: TurnNotify): Question | null => {
  if (n.level === 'blocked') return 'blocked';
  const report = parseReport(n.summary);
  return n.level === 'info' && report !== null && !report.needsNone ? 'needs' : null;
};

const classify = (t: TurnTally, sends: readonly ReportMode[], wake: boolean, judge: Judge) => {
  const notifies = t.notifies.map((n) => {
    const question = questionOf({ ...n, repeat: false });
    return { ...n, repeat: question !== null && judge.repeat(question) };
  });
  const { after: text, askAfterLastNotify } = t;
  const question = trailingQuestion({ text, askAfterLastNotify, notifies: t.notifies });
  const trailing = question === null ? null : { text: question, repeat: judge.repeat('trailing') };
  const asks = [
    ...notifies.filter((n) => questionOf(n) !== null).map((n) => n.repeat),
    ...(trailing === null ? [] : [trailing.repeat]),
  ];
  const asked: TurnOutcome['asked'] = asks.includes(false)
    ? 'new'
    : asks.length > 0
      ? 'repeat'
      : null;
  const { completion } = judge;
  const waiting = judge.waiting === true;
  const c = classifyTurn({
    notifies,
    trailing,
    sends,
    wake,
    completion,
    paused: t.paused,
    waiting,
  });
  return { c, asked };
};

const reportedOf = (t: TurnTally): boolean =>
  t.notifies.some((n) => n.level !== 'info' || parseReport(n.summary) !== null);

const of = (
  t: TurnTally,
  sends: readonly ReportMode[],
  wake: boolean,
  crash: boolean,
  judge: Judge,
): TurnOutcome => {
  const reply = t.reply === null ? {} : { replySeq: t.reply.seq };
  const summaries = t.notifies.map((n) => n.summary);
  const reported = reportedOf(t);
  if (crash) {
    const text = entryText.stopped(t.reply?.text ?? '', summaries);
    return { kind: 'crashed', waking: true, text, asked: null, stopped: false, reported, ...reply };
  }
  const { c, asked } = classify(t, sends, wake, judge);
  const kind = kindOf(c);
  const text =
    kind === 'stopped'
      ? entryText.stopped(t.reply?.text ?? '', summaries)
      : entryText.report(summaries, c.deciding, t.after);
  return { kind, waking: c.waking, text, asked, stopped: c.stopped, reported, ...reply };
};

export const turnOutcome: { of: typeof of } = { of };
