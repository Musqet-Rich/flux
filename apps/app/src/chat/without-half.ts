const fence = /^[ \t]*(?<mark>`{3,}|~{3,})/u;
const onlyMarks = /^[-*+_=#>|`~:.)\d \t]*$/u;
const isRow = (line: string | undefined): boolean => line?.trimStart().startsWith('|') === true;

const isInCode = (lines: readonly string[]): boolean => {
  let open: string | undefined;
  for (const line of lines) {
    const mark = fence.exec(line)?.[1];
    if (open === undefined) open = mark;
    else if (mark?.startsWith(open) === true && line.trim() === mark) open = undefined;
  }
  return open !== undefined;
};

// `[label](https://exa` is the label until the rest is there.
const withoutHalfLink = (line: string): string => {
  const middle = line.lastIndexOf('](');
  const start = line.lastIndexOf('[', middle);
  if (middle === -1 || start === -1 || /[)\s]/u.test(line.slice(middle))) return line;
  return line.slice(0, start) + line.slice(start + 1, middle);
};

// A text that is still being written, without the end that would be drawn as something else a
// moment later: `-` below a line makes that a heading until the item has its first word, and a table
// is only one once its second line is there.
export const withoutHalf = (text: string): string => {
  const lines = text.split('\n');
  const last = lines.pop() ?? '';
  const isCode = isInCode(lines);
  if (!onlyMarks.test(last) && !fence.test(last)) lines.push(isCode ? last : withoutHalfLink(last));
  if (!isCode && isRow(lines.at(-1)) && !isRow(lines.at(-2))) lines.pop();
  return lines.join('\n');
};
