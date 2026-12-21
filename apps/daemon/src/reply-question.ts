import type { EventPayloads } from '@flux/protocol';

import { parseReport } from './routing/parse-report.ts';

type Notify = EventPayloads['notify'];

// Whether an operator turn's reply ends on a question, for the push it leaves (operator-reply.ts,
// ADR 0049): the assistant text after the turn's last notify ends on a line that, trimmed, ends
// in `?`. Only the line end is tested, so a URL query string or `a?.b` mid-text never trips it;
// trailing `*`, `_` and backticks are stripped first. It counts only when no notify in the turn
// has a `needs:` other than `none`, since then the question is already structured. Returns the
// question line, or null. Routing never reads it: a managed turn is judged by its typed report
// (ADR 0063 § 5.1, routing/wake-rule.ts).

export interface ReplyInput {
  // The assistant text after the turn's last notify (the whole reply when it has none).
  text: string;
  notifies: readonly Notify[];
}

const asksSomething = (n: Notify): boolean => {
  const report = parseReport(n.summary);
  return report !== null && !report.needsNone;
};

export const replyQuestion = (input: ReplyInput): string | null => {
  if (input.notifies.some((n) => asksSomething(n))) return null;
  const lines = input.text.replaceAll('\r\n', '\n').trimEnd().split('\n');
  // Markdown emphasis or code around the question (`**Merge?**`) doesn't hide its `?`.
  const last = (lines.at(-1) ?? '').trim().replace(/[*_`]+$/u, '');
  return last.endsWith('?') ? last : null;
};
