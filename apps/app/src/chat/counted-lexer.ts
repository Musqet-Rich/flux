import type { Token, Tokenizer, TokensList } from 'marked';
import { Lexer } from 'marked';

import type { MathsInText } from './maths-in-text.ts';
import type { ReadLimits } from './read-limits.ts';

// What the reader looks through again and again, in the unit of `ReadLimits`: what takes as long as
// looking through one letter.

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

// Counted first, as `marked` does each in one go that cannot be stopped.
export class CountedLexer extends Lexer {
  // Each block, and each piece of a line with something in it, however short.
  static readonly forOne = 40;
  readonly #limits: ReadLimits;
  readonly #maths: MathsInText | undefined;

  constructor(tokenizer: Tokenizer, limits: ReadLimits, maths?: MathsInText) {
    super({ gfm: true, tokenizer, extensions: maths?.extensions ?? null });
    this.#limits = limits;
    this.#maths = maths;
  }

  override blockTokens(text: string, tokens?: Token[], isCut?: boolean): Token[];
  override blockTokens(text: string, tokens?: TokensList, isCut?: boolean): TokensList;
  override blockTokens(text: string, tokens?: Token[], isCut?: boolean): Token[] {
    this.#limits.look(forItems(text));
    return super.blockTokens(text, tokens, isCut);
  }

  override inlineTokens(text: string, tokens?: Token[]): Token[] {
    this.#limits.look(CountedLexer.forOne + forOpeners(text));
    const read = (): Token[] => super.inlineTokens(text, tokens);
    return this.#maths === undefined ? read() : this.#maths.within(text, read);
  }
}
