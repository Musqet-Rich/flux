import { cutEnds } from './cut-ends.ts';

export interface Span {
  text: string;
  // Where it leads, if it is a link.
  link?: string | undefined;
}

export type TextPart = { kind: 'words'; spans: readonly Span[] } | { kind: 'code'; text: string };

const fence = /^ {0,3}(`{3,}|~{3,})/u;
const address = /https?:\/\/[^\s<>"'`]+/giu;

const marks = new Set('.,;:!?*_]}');

const count = (text: string, letter: string): number => text.split(letter).length - 1;

// A full stop after an address belongs to the sentence, and so does a bracket it does not open.
// Goes from the end, a letter at a time, as an address can be as long as a whole text.
const trimmed = (found: string): string => {
  let toClose = count(found, ')') - count(found, '(');
  let end = found.length;
  for (; end > 0; end -= 1) {
    const last = found.charAt(end - 1);
    if (last === ')' && toClose > 0) toClose -= 1;
    else if (!marks.has(last)) break;
  }
  return found.slice(0, end);
};

// Only an address of the web. Anything else, such as `javascript:`, stays text.
const linkOf = (text: string): string | undefined => {
  if (!URL.canParse(text)) return undefined;
  const { protocol, href } = new URL(text);
  return protocol === 'https:' || protocol === 'http:' ? href : undefined;
};

const spansOf = (text: string): Span[] => {
  const spans: Span[] = [];
  let from = 0;
  for (const { 0: found, index } of text.matchAll(address)) {
    const shown = trimmed(found);
    const link = linkOf(shown);
    if (link === undefined) continue;
    if (index > from) spans.push({ text: text.slice(from, index) });
    spans.push({ text: shown, link });
    from = index + shown.length;
  }
  if (from < text.length) spans.push({ text: text.slice(from) });
  return spans;
};

const isEndOf = (line: string, open: string): boolean => {
  const mark = fence.exec(line)?.[1];
  return mark?.startsWith(open) === true && line.trim() === mark;
};

// What somebody wrote, as text with its line breaks and its blocks of code. Nothing in it is ever
// read as HTML. A block that is still being written goes on to the end.
export const textParts = (text: string): readonly TextPart[] => {
  const parts: TextPart[] = [];
  let lines: string[] = [];
  let open: string | undefined;

  const endWords = (): void => {
    const words = cutEnds(lines.join('\n'));
    if (words !== '') parts.push({ kind: 'words', spans: spansOf(words) });
    lines = [];
  };
  const endCode = (): void => {
    parts.push({ kind: 'code', text: lines.join('\n') });
    lines = [];
    open = undefined;
  };

  for (const line of text.split(/\r?\n/u)) {
    if (open === undefined) {
      const mark = fence.exec(line)?.[1];
      if (mark === undefined) {
        lines.push(line);
      } else {
        endWords();
        open = mark;
      }
    } else if (isEndOf(line, open)) endCode();
    else lines.push(line);
  }
  if (open === undefined) endWords();
  else endCode();
  return parts;
};
