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

const opener = /`+|[[<]/gu;

// Each of these is looked for to the end of the paragraph too, a hundred times as fast. Counted
// first, as `marked` does it in one go that cannot be stopped.
class CountedLexer extends Lexer {
  readonly #limits: ReadLimits;

  constructor(tokenizer: Tokenizer, limits: ReadLimits) {
    super({ gfm: true, tokenizer });
    this.#limits = limits;
  }

  override inlineTokens(text: string, tokens?: Token[]): Token[] {
    this.#limits.look(Math.floor(((text.match(opener)?.length ?? 0) * text.length) / 100));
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
  // A mark that opens nothing is looked for to the end of its paragraph, and this is what can take
  // very long.
  tokenizer.emStrong = (rest, masked, before) => {
    const found = emStrong(rest, masked, before);
    if (found === undefined && mayOpen(rest, before)) limits.look(rest.length);
    return found;
  };
  tokenizer.del = (rest, masked, before) => {
    const found = del(rest, masked, before);
    if (found === undefined && rest.startsWith('~')) limits.look(rest.length);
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
