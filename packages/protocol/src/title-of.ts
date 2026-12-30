// Where a sentence ends: not after a number, or a letter with a stop as in "e.g.", and not if what
// follows goes on with a small letter or a number, as in "No. 5".
const sentencesOf = /^.{1,79}(?:[!?]|(?<!(?:^|[ (])(?:\d+|(?:\p{L}\.)*\p{L}))\.)(?= [^\p{Ll}\d])/u;

// A line with nothing but a greeting: "Hello!", "Good morning", "Hi there", "hi claude", "Hi, Sam".
// Without a comma behind it, another small word may be what is asked for.
const greeting =
  /^(?:[Hh][Ii]|[Hh]iya|[Hh]ello|[Hh]ey|[Dd]ear|[Gg]ood [Mm]orning|[Gg]ood [Aa]fternoon|[Gg]ood [Ee]vening)(?:,? (?:there|all|both|folks|again|everyone|team|claude|\p{Lu}[\p{L}\p{M}'-]*|[\p{L}\p{M}'-]+(?=,)))?[^\p{L}\p{N}]*$/u;

const fence = /^(?:(`{3,})[^`]*|(~{3,}).*)$/u;

// Neither does a line without a letter or a number.
const saysSomething = (line: string): boolean => /[\p{L}\p{N}]/u.test(line) && !greeting.test(line);

// The lines of the message, those of its code blocks last. The marks of a block are not among them.
const wordsFirst = (lines: readonly string[]): string[] => {
  const words: string[] = [];
  const code: string[] = [];
  let mark: string | undefined;
  for (const line of lines) {
    if (mark === undefined) {
      const [, ticks, waves] = fence.exec(line) ?? [];
      mark = ticks ?? waves;
      if (mark === undefined) words.push(line);
      // It ends with the same mark, or a longer one, and nothing else.
    } else if (line.startsWith(mark) && new Set(line).size === 1) mark = undefined;
    else code.push(line);
  }
  return [...words, ...code];
};

// The title of a session that begins with this message: the first line that says something, if it
// is short enough, else as many whole sentences as fit, else what fits of it, cut between two
// words. A line of code only if there are no words beside it. At most 80 letters. The patterns
// count letters, so none is cut in two.
export const titleOf = (text: string): string => {
  const lines = text
    .trim()
    .split(/[\r\n]/u)
    .map((one) => one.trim().replaceAll(/\s+/gu, ' '));
  const line = wordsFirst(lines).find((one) => saysSomething(one)) ?? lines.slice(0, 1).join('');
  const [sentences = ''] = sentencesOf.exec(line) ?? [];
  // "Hi." says nothing, so it takes three words.
  const enough = sentences.split(' ').length > 2 ? sentences : undefined;
  const whole = /^.{0,80}$/u.test(line) ? line : enough;
  // Without the full stop, but with all of "...".
  if (whole !== undefined) return whole.replace(/(?<!\.)\.$/u, '');
  const part = line.replace(/^(.{1,79}) .*$/u, '$1').replace(/^(.{79}).+$/u, '$1');
  return `${part.replace(/[\s,;:.-]+$/u, '')}…`;
};
