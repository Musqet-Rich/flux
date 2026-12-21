// A report kept whole for a manager's read (ADR 0063 § 2): flattened to one line, so a status
// with line breaks cannot start a line of its own in the reader's output (a line that would read
// as one of the box's), and cut only past `cap` characters, saying how many it left out. The read
// digest's report and notify lines (read-target.ts) and the list's last reports (report-line.ts)
// share it. A character here is a grapheme (what a reader sees as one), so the cut never splits
// an emoji, joined or not, or a surrogate pair.

const cap = 4_000;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export const wholeLine = (text: string): string => {
  const flat = text.replaceAll(/\s*\n\s*/gu, ' ').trim();
  // Only a text that could be over the cap is segmented: no grapheme is shorter than one unit.
  if (flat.length <= cap) return flat;
  const parts = Array.from(graphemes.segment(flat), (s) => s.segment);
  return parts.length > cap
    ? `${parts.slice(0, cap).join('')}… (${String(parts.length - cap)} more characters)`
    : flat;
};
