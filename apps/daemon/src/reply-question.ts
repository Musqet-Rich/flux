// Whether an operator turn's reply ends on a question, for the push it leaves (operator-reply.ts,
// ADR 0049): the turn's assistant text ends on a line that, trimmed, ends in `?`. Only the line
// end is tested, so a URL query string or `a?.b` mid-text never trips it; trailing `*`, `_` and
// backticks are stripped first. Returns the question line, or null. Routing never reads it: a
// managed turn is judged by its typed report (ADR 0063 § 5.1, routing/wake-rule.ts).

export const replyQuestion = (text: string): string | null => {
  const lines = text.replaceAll('\r\n', '\n').trimEnd().split('\n');
  // Markdown emphasis or code around the question (`**Merge?**`) doesn't hide its `?`.
  const last = (lines.at(-1) ?? '').trim().replace(/[*_`]+$/u, '');
  return last.endsWith('?') ? last : null;
};
