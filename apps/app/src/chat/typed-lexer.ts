import type { Token, Tokenizer, TokensList } from 'marked';

import { CountedLexer } from './counted-lexer.ts';
import type { MathsInText } from './maths-in-text.ts';
import type { ReadLimits } from './read-limits.ts';

const none = (): undefined => {
  // None is ever found.
};

// Changes what would not be as a person typed it. Dashes right below a text are a line across then, as they
// are below anything else, and `===` is text.
const asTyped = (tokenizer: Tokenizer): void => {
  tokenizer.lheading = none;
  const codespan = tokenizer.codespan.bind(tokenizer);
  tokenizer.codespan = (rest) => {
    const found = codespan(rest);
    // To the reader, code in a sentence is one line.
    if (found?.raw.includes('\n') !== true) return found;
    const marks = found.raw.search(/[^`]/u);
    const text = found.raw.slice(marks, -marks);
    // The blank that sets a backtick in the code apart from the marks.
    const isSpaced = text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '';
    return { ...found, text: isSpaced ? text.slice(1, -1) : text };
  };
};

// `text` with the blanks before each of its lines, which are left in `raw`.
const indented = (text: string, raw: string): string => {
  const before = raw.split('\n');
  return text
    .split('\n')
    .map((line, at) => {
      const typed = before[at] ?? line;
      // The box of a thing to do is in `raw` only.
      return typed.trimStart() === line.trimStart() ? typed : line;
    })
    .join('\n');
};

// Reads a text as a person typed it. What they indented stays so, such as code without marks around it.
export class TypedLexer extends CountedLexer {
  // The blocks of words, each by the list that what is in it will be put in.
  readonly #words = new WeakMap<Token[], Token>();

  constructor(tokenizer: Tokenizer, limits: ReadLimits, maths?: MathsInText) {
    asTyped(tokenizer);
    super(tokenizer, limits, maths);
  }

  override blockTokens(text: string, tokens?: Token[], isCut?: boolean): Token[];
  override blockTokens(text: string, tokens?: TokensList, isCut?: boolean): TokensList;
  override blockTokens(text: string, tokens: Token[] = [], isCut?: boolean): Token[] {
    // Only what is new, or else each item of a long list would go through all of it. The last one may go on.
    const from = Math.max(0, tokens.length - 1);
    const all = super.blockTokens(text, tokens, isCut);
    for (let at = from; at < all.length; at += 1) {
      const token = all[at];
      if (token?.type !== 'paragraph' && token?.type !== 'text') continue;
      if (token.tokens !== undefined) this.#words.set(token.tokens, token);
    }
    return all;
  }

  override inlineTokens(text: string, tokens: Token[] = []): Token[] {
    const block = this.#words.get(tokens);
    return super.inlineTokens(block === undefined ? text : indented(text, block.raw), tokens);
  }
}
