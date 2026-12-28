// A text without its end of blanks and without the empty lines before its first one. The blanks
// before the first word stay, as they may belong to a piece of code. Each letter is looked at once
// or twice: a pattern such as `\s+$` starts again at each blank, and a long run of them would hold
// up the page.
export const cutEnds = (text: string): string => {
  let from = 0;
  for (;;) {
    const end = text.indexOf('\n', from);
    if (end === -1 || text.slice(from, end).trim() !== '') return text.slice(from).trimEnd();
    from = end + 1;
  }
};
