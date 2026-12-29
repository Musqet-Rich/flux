import type { TokensList } from 'marked';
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

const noHtml = (): undefined => {
  // None is ever found.
};

// Markdown in its pieces. `marked` is used for this only: the HTML it could make is never asked for.
export const lexMarkdown = (text: string, limits: ReadLimits): TokensList => {
  const tokenizer = new Tokenizer();
  const space = tokenizer.space.bind(tokenizer);
  const escape = tokenizer.escape.bind(tokenizer);
  const table = tokenizer.table.bind(tokenizer);
  // The first thing tried at each step, between lines and inside one.
  tokenizer.space = (rest) => {
    limits.checkTime();
    return space(rest);
  };
  tokenizer.escape = (rest) => {
    limits.checkTime();
    return escape(rest);
  };
  // HTML is shown as text, so it does not take the lines below it out of the Markdown.
  tokenizer.html = noHtml;
  tokenizer.table = (rest) => {
    limits.draw(0, cellsOf(rest));
    return table(rest);
  };
  return new Lexer({ gfm: true, tokenizer }).lex(text);
};
