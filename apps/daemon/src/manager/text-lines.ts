// The line breaks Python's `splitlines` takes, not just `\n`: a payload's text is split on each, so
// none can start a line that reads as one of the box's (whole-line.ts, manager-events.ts). A plain
// scan, not a regular expression, so a split stays linear however many breaks run together.
const breaks = new Set([
  '\n',
  '\v',
  '\f',
  '\u001C',
  '\u001D',
  '\u001E',
  '\u0085',
  '\u2028',
  '\u2029',
]);

const split = (text: string): string[] => {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] ?? '';
    // `\r\n` is one break.
    const width = c === '\r' && text[i + 1] === '\n' ? 2 : 1;
    if (c === '\r' || breaks.has(c)) {
      lines.push(text.slice(start, i));
      i += width - 1;
      start = i + 1;
    }
  }
  lines.push(text.slice(start));
  return lines;
};

const filled = (l: string): boolean => l.trim() !== '';

// The text's lines, the blank ones at either end left out, the rest as written.
export const textLines = (text: string): string[] => {
  const lines = split(text);
  return lines.slice(
    lines.findIndex((l) => filled(l)),
    lines.findLastIndex((l) => filled(l)) + 1,
  );
};
