import type { ReportMode, TurnClass } from './classify-turn.ts';
import { classifyTurn } from './classify-turn.ts';
import { entryText } from './entry-text.ts';
import { trailingQuestion } from './trailing-question.ts';
import type { TurnTally } from './turn-tally.ts';

// A finished turn as an entry's content (ADR 0042 §§ 5, 6), pure. A crash is `crashed`, waking.
// Otherwise the turn is classified (classify-turn.ts) with its sender's `report` mode: `stopped`
// with no `done` or `blocked`, except a `wake` turn's passing `info` (digest progress). § 19's
// repeat rule is not judged yet, so nothing is a repeat: the waking direction.

export interface TurnOutcome {
  kind: string;
  waking: boolean;
  text: string;
  replySeq?: number;
}

const kindOf = (c: TurnClass): string => {
  if (c.stopped) return c.kind === 'info' && !c.waking ? 'info' : 'stopped';
  return c.kind === 'repeat' ? 'needs' : c.kind;
};

const classify = (t: TurnTally, sends: readonly ReportMode[], wake: boolean): TurnClass => {
  const notifies = t.notifies.map((n) => ({ ...n, repeat: false }));
  const { after: text, askAfterLastNotify } = t;
  const question = trailingQuestion({ text, askAfterLastNotify, notifies: t.notifies });
  const trailing = question === null ? null : { text: question, repeat: false };
  return classifyTurn({ notifies, trailing, sends, wake, completion: false });
};

const of = (
  t: TurnTally,
  sends: readonly ReportMode[],
  wake: boolean,
  crash: boolean,
): TurnOutcome => {
  const reply = t.reply === null ? {} : { replySeq: t.reply.seq };
  const summaries = t.notifies.map((n) => n.summary);
  if (crash) {
    const text = entryText.stopped(t.reply?.text ?? '', summaries);
    return { kind: 'crashed', waking: true, text, ...reply };
  }
  const c = classify(t, sends, wake);
  const kind = kindOf(c);
  const text =
    kind === 'stopped'
      ? entryText.stopped(t.reply?.text ?? '', summaries)
      : entryText.report(summaries, c.deciding, t.after);
  return { kind, waking: c.waking, text, ...reply };
};

export const turnOutcome: { of: typeof of } = { of };
