// A report kept whole for a manager's read (ADR 0063 § 2): flattened to one line, so a status
// with line breaks cannot start a line of its own in the reader's output (a line that would read
// as one of the box's), and cut only past `cap` characters, saying how many it left out. The read
// digest's report and notify lines (read-target.ts) and the list's last reports (report-line.ts)
// share it. A character here is a grapheme (what a reader sees as one), so the cut never splits
// an emoji, joined or not, or a surrogate pair.

const cap = 4_000;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
// Every line break a reader may honour, not just `\n`.
const lineBreak = /\s*(?:\r\n?|[\n\u0085\u2028\u2029])\s*/gu;

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

export const wholeLine = (text: string): string => {
  const flat = text.replaceAll(lineBreak, ' ').trim();
  // Only a text that could be over the cap is segmented: no grapheme is shorter than one unit.
  if (flat.length <= cap) return flat;
  // Counted, not collected, past the cap, so a long text builds no array of its graphemes.
  let count = 0;
  let end = 0;
  for (const { index } of graphemes.segment(flat)) {
    if (count === cap) end = index;
    count += 1;
  }
  return count > cap ? `${flat.slice(0, end)}… (${plural(count - cap, 'more character')})` : flat;
};
