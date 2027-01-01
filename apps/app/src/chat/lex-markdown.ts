import type { TokensList } from 'marked';
import { Tokenizer } from 'marked';

import { CountedLexer } from './counted-lexer.ts';
import type { Writer } from './markdown-tree.ts';
import type { MathsInText } from './maths-in-text.ts';
import { mathsInText } from './maths-in-text.ts';
import type { ReadLimits } from './read-limits.ts';
import { TypedLexer } from './typed-lexer.ts';

const rule = /^[ \t]*[|:-][ \t|:-]*$/u;

// How many cells a table at the start of `text` may get. Each row is filled up to the length of the
// first, so a few letters can make very many.
const cellsOf = (text: string): number => {
  const first = text.indexOf('\n');
  const second = text.indexOf('\n', first + 1);
  if (first === -1 || second === -1 || !rule.test(text.slice(first + 1, second))) return 0;
  const end = text.indexOf('\n\n', second);
  const rows = text.slice(second, end === -1 ? undefined : end).split('\n').length;
  return text.slice(0, first).split('|').length * rows;
};

const letter = /[\p{L}\p{N}]/u;

// Whether `*` or `_` at the start of `rest` may open something: not before a blank, nor `_` in a name.
const mayOpen = (rest: string, before = ''): boolean =>
  (rest.startsWith('*') || (rest.startsWith('_') && !letter.test(before))) &&
  rest.charAt(1).trim() !== '';

// At each line in an item the reader looks for the line below a heading, up to an empty line.
const forHeading = (rest: string): number => {
  const end = rest.indexOf('\n\n');
  return end === -1 ? rest.length : end;
};

// A mark such as `*` that opens nothing is looked for to the end, and more than once.
const forMark = (rest: string): number => rest.length * 8;

// Most texts have none of these, and are read without looking for maths.
const mayHaveMaths = /\$|\\[([]/u;

const none = (): undefined => {
  // None is ever found.
};

// `=` or `-` below a line of text makes a heading of it, but not if it is in a formula that begins there.
const countHeadings = (tokenizer: Tokenizer, limits: ReadLimits, maths?: MathsInText): void => {
  const lheading = tokenizer.lheading.bind(tokenizer);
  tokenizer.lheading = (rest) => {
    const found = lheading(rest);
    if (found === undefined) limits.look(forHeading(rest));
    const formula = found && maths?.nextBlock(rest);
    const isInFormula = found !== undefined && formula !== undefined && formula < found.raw.length;
    return isInFormula ? undefined : found;
  };
};

// Markdown in its pieces. `marked` is used for this only: the HTML it could make is never asked for.
export const lexMarkdown = (text: string, limits: ReadLimits, by: Writer): TokensList => {
  const tokenizer = new Tokenizer();
  const maths = mayHaveMaths.test(text) ? mathsInText(limits) : undefined;
  const emStrong = tokenizer.emStrong.bind(tokenizer);
  const del = tokenizer.del.bind(tokenizer);
  const list = tokenizer.list.bind(tokenizer);
  const blockquote = tokenizer.blockquote.bind(tokenizer);
  const table = tokenizer.table.bind(tokenizer);
  tokenizer.emStrong = (rest, masked, before) => {
    const found = emStrong(rest, masked, before);
    if (found === undefined && mayOpen(rest, before)) limits.look(forMark(rest));
    return found;
  };
  tokenizer.del = (rest, masked, before) => {
    const found = del(rest, masked, before);
    if (found === undefined && rest.startsWith('~')) limits.look(forMark(rest));
    return found;
  };
  // The first that is tried at each block.
  const space = tokenizer.space.bind(tokenizer);
  tokenizer.space = (rest) => {
    limits.look(CountedLexer.forOne);
    return space(rest);
  };
  countHeadings(tokenizer, limits, maths);
  // These two read what is inside them before they are done. Stopped here, and not by the room the
  // device has for calls.
  let depth = 0;
  const within = <Found>(read: () => Found): Found => {
    limits.draw(depth, 0);
    depth += 1;
    const found = read();
    depth -= 1;
    return found;
  };
  tokenizer.list = (rest) => within(() => list(rest));
  tokenizer.blockquote = (rest) => within(() => blockquote(rest));
  // HTML is shown as text, so it does not take the lines below it out of the Markdown.
  tokenizer.html = none;
  tokenizer.table = (rest) => {
    limits.draw(0, cellsOf(rest));
    return table(rest);
  };
  const Reader = by === 'person' ? TypedLexer : CountedLexer;
  return new Reader(tokenizer, limits, maths).lex(text);
};
