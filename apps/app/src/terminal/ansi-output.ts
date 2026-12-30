import type { AnsiStyle } from './ansi-style.ts';
import { ansiStyle } from './ansi-style.ts';

export interface Piece {
  readonly text: string;
  readonly style: AnsiStyle;
}

// What a command has said, ready to be shown. Every change makes a new one, which shares with the
// one before all that has stayed the same.
export interface AnsiOutput {
  // Lines that are complete, many in each, so that a long output is drawn once and not each time.
  readonly blocks: readonly (readonly Piece[])[];
  // The last line, which may still go on or be written over.
  readonly open: readonly Piece[];
  readonly style: AnsiStyle;
  // The beginning of a code that has not come whole yet.
  readonly rest: string;
  // What comes next is written over the last line, as a progress bar does it.
  readonly isBack: boolean;
}

const empty: AnsiOutput = {
  blocks: [],
  open: [],
  style: ansiStyle.plain,
  rest: '',
  isBack: false,
};

const escape = '\u{1B}';
// A block that has as many letters gets no more.
const fullBlock = 8000;

const lengthOf = (pieces: readonly Piece[]): number =>
  pieces.reduce((sum, { text }) => sum + text.length, 0);

// All that is not to be seen, but for the tab.
const withoutControls = (text: string): string => text.replaceAll(/[^\P{Cc}\t]/gu, '');

// One text is read into it, part by part.
class Reader {
  readonly #blocks: (readonly Piece[])[];
  // Complete lines since then.
  readonly #done: Piece[] = [];
  #open: Piece[];
  #style: AnsiStyle;
  #isBack: boolean;
  #rest = '';

  constructor({ blocks, open, style, isBack }: AnsiOutput) {
    this.#blocks = [...blocks];
    this.#open = [...open];
    this.#style = style;
    this.#isBack = isBack;
  }

  read(text: string): AnsiOutput {
    const [before = '', ...parts] = text.split(escape);
    this.#words(before);
    for (const [at, part] of parts.entries()) this.#code(part, at === parts.length - 1);
    const last = this.#blocks.at(-1);
    const isRoom = last !== undefined && lengthOf(last) < fullBlock;
    if (this.#done.length > 0) {
      this.#blocks.splice(-1, isRoom ? 1 : 0);
      this.#blocks.push(isRoom ? [...last, ...this.#done] : this.#done);
    }
    return {
      blocks: this.#blocks,
      open: this.#open,
      style: this.#style,
      rest: this.#rest,
      isBack: this.#isBack,
    };
  }

  // What stands after an escape. Of all codes only those about how letters look are followed.
  #code(part: string, isLast: boolean): void {
    // A title or a link: it goes on until a bell, or the next escape.
    if (/^[\]PX^_]/u.test(part)) {
      const bell = part.indexOf('\u0007');
      if (bell !== -1) this.#words(part.slice(bell + 1));
      else if (isLast) this.#rest = escape + part;
      return;
    }
    const [code = '', numbers, end] =
      /^\[([0-?]*)[ -/]*([@-~]?)/u.exec(part) ?? /^[ -/]*[0-~]?/u.exec(part) ?? [];
    const isWhole = end === undefined ? /[0-~]$/u.test(code) : end !== '';
    if (!isWhole && isLast && code === part) {
      this.#rest = escape + part;
      return;
    }
    if (end === 'm' && /^[\d;]*$/u.test(numbers ?? '')) {
      this.#style = ansiStyle.after(this.#style, numbers ?? '');
    }
    this.#words(part.slice(code.length));
  }

  // Text with ends of lines in it, and the way back to the start of one.
  #words(text: string): void {
    for (const part of text.split(/([\r\n])/u)) {
      if (part === '\n') {
        this.#put('\n');
        for (const piece of this.#open) Reader.#join(this.#done, piece);
        this.#open = [];
        this.#isBack = false;
      } else if (part === '\r') this.#isBack = true;
      else this.#over(withoutControls(part));
    }
  }

  #over(text: string): void {
    if (text === '') return;
    if (this.#isBack) this.#open = [];
    this.#isBack = false;
    this.#put(text);
  }

  #put(text: string): void {
    Reader.#join(this.#open, { text, style: this.#style });
  }

  // What looks the same is one piece, however many lines it has.
  static #join(pieces: Piece[], { text, style }: Piece): void {
    const last = pieces.at(-1);
    if (last?.style === style) pieces.splice(-1, 1, { text: last.text + text, style });
    else pieces.push({ text, style });
  }
}

// Goes on with what has come since, wherever that was cut.
const add = (output: AnsiOutput, text: string): AnsiOutput =>
  new Reader(output).read(output.rest + text);

// Only the words, to be copied.
const words = ({ blocks, open }: AnsiOutput): string =>
  [...blocks, open].flatMap((pieces) => pieces.map(({ text }) => text)).join('');

export const ansiOutput: { empty: AnsiOutput; add: typeof add; words: typeof words } = {
  empty,
  add,
  words,
};
