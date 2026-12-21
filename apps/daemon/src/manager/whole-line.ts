// A report kept whole for a manager's read (ADR 0063 § 2): flattened to one line, so a status
// with line breaks cannot start a line of its own in the reader's output (a line that would read
// as one of the box's), and cut only past `cap` characters, saying how many it left out. The read
// digest's report and notify lines (read-target.ts) and the list's last reports (report-line.ts)
// share it.

const cap = 4_000;

export const wholeLine = (text: string): string => {
  const flat = text.replaceAll(/\s*\n\s*/gu, ' ').trim();
  return flat.length > cap
    ? `${flat.slice(0, cap)}… (${String(flat.length - cap)} more characters)`
    : flat;
};
