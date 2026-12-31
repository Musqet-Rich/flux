export interface TextPart {
  text: string;
  // Stands for characters that cannot be seen.
  isMark: boolean;
}

// What cannot be seen, or shows what follows it turned round. Tabs and the ends of lines are none.
// The last is a braille sign without a dot.
const unseen =
  /(?!\t|\n|\r(?:\n|$))[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB\u2800]/u;
// The same characters where writing needs them. They are inside these emoji: a flag with letters in it, a
// key, and pictures that are joined or have a colour.
const flag =
  /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/u;
const key = /[#*\d]\uFE0F\u20E3/u;
const picture =
  /\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|[\uFE0E\uFE0F])?(?:\u200D\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F)?)*/u;
// Between Arabic letters, as Persian has it, and after the sign of Indian scripts that takes a vowel away.
const joiner =
  /(?<=\p{Script_Extensions=Arabic})\u200C(?=\p{Script_Extensions=Arabic})|(?<=[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA])[\u200C\u200D]/u;

const needed = [flag, key, picture, joiner].map(({ source }) => source).join('|');
const found = new RegExp(`${needed}|(?<hidden>${unseen.source})`, 'gu');

// More than any honest text has. Each is an element of the page, and too many make it slow.
const mostMarks = 1000;

interface Run {
  from: number;
  to: number;
  // Each with how often it comes in a row.
  codes: { code: string; times: number }[];
}

const codeOf = (hidden: string): string =>
  `U+${(hidden.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;

// Those that follow each other are one run.
const runsOf = (text: string): readonly Run[] => {
  const runs: Run[] = [];
  for (const { index, groups } of text.matchAll(found)) {
    const hidden = groups?.['hidden'];
    if (hidden === undefined) continue;
    const to = index + hidden.length;
    let run = runs.at(-1);
    if (run?.to === index) run.to = to;
    else {
      run = { from: index, to, codes: [] };
      runs.push(run);
    }
    const code = codeOf(hidden);
    const last = run.codes.at(-1);
    if (last?.code === code) last.times += 1;
    else run.codes.push({ code, times: 1 });
  }
  return runs;
};

const markOf = ({ codes }: Run): string =>
  `[${codes.map(({ code, times }) => (times === 1 ? code : `${code} ×${String(times)}`)).join(' ')}]`;

// A text with a mark such as `[U+202E]` in the place of what cannot be seen in it, so that code reads as
// what it is. After very many of them the rest is one part, with the marks as text.
export const hiddenMarks = (text: string): readonly TextPart[] => {
  const runs = runsOf(text);
  const parts: TextPart[] = [];
  let from = 0;
  for (const run of runs.slice(0, mostMarks)) {
    if (run.from > from) parts.push({ text: text.slice(from, run.from), isMark: false });
    parts.push({ text: markOf(run), isMark: true });
    from = run.to;
  }
  let rest = '';
  for (const run of runs.slice(mostMarks)) {
    rest += text.slice(from, run.from) + markOf(run);
    from = run.to;
  }
  rest += text.slice(from);
  return rest === '' ? parts : [...parts, { text: rest, isMark: false }];
};
