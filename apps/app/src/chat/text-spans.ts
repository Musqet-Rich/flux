import { cutEnds } from './cut-ends.ts';
import { leadsTo } from './leads-to.ts';
import { safeLink } from './safe-link.ts';
import { unturned } from './unturned.ts';

export interface Span {
  text: string;
  // Where it leads, if it is a link.
  link?: string | undefined;
  // Said behind it.
  leadsTo?: string | undefined;
}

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

// What somebody wrote, letter for letter, with the addresses of the web in it as links.
export const textSpans = (written: string): readonly Span[] => {
  const text = cutEnds(written);
  const spans: Span[] = [];
  let from = 0;
  for (const { 0: found, index } of text.matchAll(address)) {
    const shown = trimmed(found);
    const link = safeLink(shown);
    if (link === undefined) continue;
    if (index > from) spans.push({ text: text.slice(from, index) });
    const label = unturned(shown);
    spans.push({ text: label, link, leadsTo: leadsTo(label, link) });
    from = index + shown.length;
  }
  if (from < text.length) spans.push({ text: text.slice(from) });
  return spans;
};
