import { lineBreak } from './line-break.ts';

// A report kept whole for a manager's read (ADR 0063 § 2): flattened to one line, so a status
// with line breaks cannot start a line of its own in the reader's output (a line that would read
// as one of the box's), and cut only past `cap` characters (UTF-16 units, like the box's other
// caps), saying how many it left out. The cut falls on a grapheme boundary at or before the cap,
// so it never splits an emoji, joined or not, or a surrogate pair. The read digest's report and
// notify lines (read-target.ts) and the list's last reports (report-line.ts) share it.

const cap = 4_000;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const breaks = new RegExp(String.raw`\s*(?:${lineBreak})\s*`, 'gu');

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

// Where the first grapheme that would end past the cap starts; only segments up to it.
const cutAt = (flat: string): number => {
  for (const { index, segment } of graphemes.segment(flat)) {
    if (index + segment.length > cap) return index;
  }
  return flat.length;
};

export const wholeLine = (text: string): string => {
  const flat = text.replaceAll(breaks, ' ').trim();
  if (flat.length <= cap) return flat;
  const end = cutAt(flat);
  return `${flat.slice(0, end)}… (${plural(flat.length - end, 'more character')})`;
};
