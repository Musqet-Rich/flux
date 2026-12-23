import { clipLine } from '../clip-line.ts';

// A reply's start as one plain line for the session's tree row (ADR 0042 § 17): leading headings
// are skipped when text follows them, and the marks that carry no words are dropped. Not a
// Markdown parser: a mark it does not know shows as written.

// Enough of the reply to fill the line, so a long one costs no more than a short one.
const start = 2000;

// Bold and code only as pairs, so a glob in a code span or a lone `**` keeps its stars.
const plain = (line: string): string =>
  line
    .replace(/^[\s>]*(?:#{1,6}\s|[-*+]\s)?/u, '')
    .replaceAll(
      /`([^`]*)`|\*\*(\S[^*]*)\*\*/gu,
      (_, code?: string, bold?: string) => code ?? (bold ?? '').replaceAll('`', ''),
    )
    .replaceAll(/\[([^[\]]*)\]\([^()]*\)/gu, '$1')
    .trim();

// A code fence, a rule, or a table's or heading's underline.
const isMarks = (line: string): boolean => /^(?:(?:```|~~~).*|[-*_=|:\s]*)$/u.test(line);

// Null when the reply has no words, so the row keeps the line it had.
export const replyLine = (text: string): string | null => {
  const lines = text
    .slice(0, start)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isMarks(line));
  const body = lines.findIndex((line) => !/^#{1,6}\s/u.test(line));
  const words = lines
    .slice(Math.max(body, 0))
    .map((line) => plain(line))
    .filter((line) => line !== '');
  return words.length === 0 ? null : clipLine(words.join(' '));
};
