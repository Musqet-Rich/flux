import { withoutWords } from './without-words.ts';

// Brackets that need no partner.
const loose = /\\(?:left|right|middle|[bB]igg?[lrm]?)\s*(?:\\[{}|A-Za-z]+|[()[\]|.<>/])/gu;
const marks = /\\[{}]|\\[^{}]|[()[\]{}|,]/gu;
const opens: ReadonlySet<string> = new Set(['(', '[', '{', '\\{']);
const partners: ReadonlyMap<string, string> = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
  ['\\}', '\\{'],
]);

// The names before a bracket in which one `|` means "given that": any letter for ( ), and E, the
// mean, for [ ].
const beforeRound =
  /(?:^|[^A-Za-z\\])(?:[A-Za-z]|Pr|\\(?:Pr|mathbb|mathrm|mathbf)(?:\{[A-Za-z]+\})?)(?:_(?:\w|\\[a-z]+|\{[^{}]*\}))?$/u;
const beforeSquare =
  /(?:^|[^A-Za-z\\])(?:E|\\(?:mathbb|mathrm)\{E\})(?:_(?:\w|\\[a-z]+|\{[^{}]*\}))?$/u;
// No such name is longer.
const longestName = 80;

interface Open {
  mark: string;
  // Where what is inside it begins.
  at: number;
  lines: number;
  commas: number;
}

const isGiven = ({ mark, at }: Open, end: number, tex: string): boolean => {
  const from = at - mark.length;
  const name = tex.slice(Math.max(0, from - longestName), from);
  const isNamed =
    (mark === '(' && beforeRound.test(name)) || (mark === '[' && beforeSquare.test(name));
  return (
    isNamed &&
    tex
      .slice(at, end)
      .split('|')
      .every((side) => side.trim() !== '')
  );
};

// Whether the brackets of a formula pair, and so do the lines `|`. Two are let in by name: P(A|B) and
// [0,1). Not the first right after a quote, where `"$p(js|ts)$"` is a pattern.
export const isPaired = (tex: string, before: string): boolean => {
  const bare = withoutWords(tex, ' ').replaceAll(loose, ' ');
  const mayBeGiven = !/["'“‘]/u.test(before);
  const open: Open[] = [];
  let last: Open = { mark: '', at: 0, lines: 0, commas: 0 };
  for (const { 0: mark, index } of bare.matchAll(marks)) {
    const partner = partners.get(mark);
    if (mark === '|') last.lines += 1;
    else if (mark === ',') last.commas += 1;
    else if (opens.has(mark)) {
      open.push(last);
      last = { mark, at: index + mark.length, lines: 0, commas: 0 };
    } else if (partner !== undefined) {
      const isInterval =
        /^[([][)\]]$/u.test(last.mark + mark) && last.commas === 1 && last.lines === 0;
      if (last.mark !== partner && !isInterval) return false;
      const isOne = mayBeGiven && last.lines === 1 && isGiven(last, index, bare);
      const outer = open.pop();
      if (outer === undefined || (last.lines % 2 === 1 && !isOne)) return false;
      last = outer;
    }
  }
  return open.length === 0 && last.lines % 2 === 0;
};
