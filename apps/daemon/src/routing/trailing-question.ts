import type { EventPayloads } from '@flux/protocol';

import { parseReport } from './parse-report.ts';

type Notify = EventPayloads['notify'];

// ADR 0042 § 19's trailing question: a turn whose assistant text after its last notify ends on a
// line that, trimmed, ends in `?`. Only the line end is tested, so a URL query string or `a?.b`
// mid-text never trips it; trailing `*`, `_` and backticks are stripped first. It counts only when
// the turn has no ask after its last notify and no notify whose `needs:` is other than `none`,
// since then the question is already structured.
// Returns the question line, which the router treats as the turn's `needs:`, or null. The report
// gate no longer reads it (ADR 0063 § 4.1); it goes with the typed wake rules (build slice 6).

export interface TrailingInput {
  // The assistant text after the turn's last notify (the whole reply when it has none).
  text: string;
  askAfterLastNotify: boolean;
  notifies: readonly Notify[];
}

const asksSomething = (n: Notify): boolean => {
  const report = parseReport(n.summary);
  return report !== null && !report.needsNone;
};

export const trailingQuestion = (input: TrailingInput): string | null => {
  if (input.askAfterLastNotify || input.notifies.some((n) => asksSomething(n))) return null;
  const lines = input.text.replaceAll('\r\n', '\n').trimEnd().split('\n');
  // Markdown emphasis or code around the question (`**Merge?**`) doesn't hide its `?`.
  const last = (lines.at(-1) ?? '').trim().replace(/[*_`]+$/u, '');
  return last.endsWith('?') ? last : null;
};
