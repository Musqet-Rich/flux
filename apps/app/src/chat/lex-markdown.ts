import type { Token, TokensList } from 'marked';
import { Lexer, Tokenizer } from 'marked';

import type { ReadLimits } from './read-limits.ts';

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

// What the reader looks through again and again, in the unit of `ReadLimits`: what takes as long as
// looking through one letter.

// Each block, and each piece of a line with something in it, however short.
const forOne = 40;

const opener = /`+|[[<]/gu;
// Each of these is looked for to the end of the paragraph, a hundred times as fast as the rest. In the
// label of a link a run of backticks is also tried at each of its lengths.
const forOpeners = (text: string): number => {
  let letters = 0;
  for (const [{ length }] of text.matchAll(opener)) letters += text.length + 7 * length * length;
  return Math.floor(letters / 100);
};

const item = /^[ >]*(?:[*+-]|\d{1,9}[.)])(?:\s|$)/u;
// Where an item of a list ends for certain, also in a quote: at the next one, or at words after an empty
// line.
const itemEnd = /\n(?=(?:> ?)*(?:[*+-]|\d{1,9}[.)])[ \t\n])|\n[ \t>]*\n(?=(?:> ?)*[^\s>])/u;
// With each of its lines an item is copied.
const forItems = (text: string): number => {
  let letters = 0;
  for (const part of text.split(itemEnd)) {
    if (item.test(part)) letters += part.length * part.split('\n').length;
  }
  return Math.floor(letters / 1000);
};

// At each line in an item the reader looks for the line below a heading, up to an empty line.
const forHeading = (rest: string): number => {
  const end = rest.indexOf('\n\n');
  return end === -1 ? rest.length : end;
};

// A mark such as `*` that opens nothing is looked for to the end, and more than once.
const forMark = (rest: string): number => rest.length * 8;

// Counted first, as `marked` does each in one go that cannot be stopped.
class CountedLexer extends Lexer {
  readonly #limits: ReadLimits;

  constructor(tokenizer: Tokenizer, limits: ReadLimits) {
    super({ gfm: true, tokenizer });
    this.#limits = limits;
  }

  override blockTokens(text: string, tokens?: Token[], isCut?: boolean): Token[];
  override blockTokens(text: string, tokens?: TokensList, isCut?: boolean): TokensList;
  override blockTokens(text: string, tokens?: Token[], isCut?: boolean): Token[] {
    this.#limits.look(forItems(text));
    return super.blockTokens(text, tokens, isCut);
  }

  override inlineTokens(text: string, tokens?: Token[]): Token[] {
    this.#limits.look(forOne + forOpeners(text));
    return super.inlineTokens(text, tokens);
  }
}

const noHtml = (): undefined => {
  // None is ever found.
};

// Markdown in its pieces. `marked` is used for this only: the HTML it could make is never asked for.
export const lexMarkdown = (text: string, limits: ReadLimits): TokensList => {
  const tokenizer = new Tokenizer();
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
    limits.look(forOne);
    return space(rest);
  };
  const lheading = tokenizer.lheading.bind(tokenizer);
  tokenizer.lheading = (rest) => {
    const found = lheading(rest);
    if (found === undefined) limits.look(forHeading(rest));
    return found;
  };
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
  tokenizer.html = noHtml;
  tokenizer.table = (rest) => {
    limits.draw(0, cellsOf(rest));
    return table(rest);
  };
  return new CountedLexer(tokenizer, limits).lex(text);
};
