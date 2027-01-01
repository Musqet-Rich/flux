import type { MarkedOptions } from 'marked';

import { blockMaths } from '../maths/block-maths.ts';
import { lineMaths } from '../maths/line-maths.ts';
import type { MathsFound } from '../maths/maths-found.ts';
import type { MathsToken } from './is-maths-token.ts';
import type { ReadLimits } from './read-limits.ts';

export interface MathsInText {
  extensions: NonNullable<MarkedOptions['extensions']>;
  // Where the next formula in lines of its own begins, in the lines up to an empty one.
  nextBlock: (rest: string) => number | undefined;
  // Has to be around the reading of what is inside a line: `marked` does not say what was before.
  within: <Made>(text: string, read: () => Made) => Made;
}

const emptyLine = /\n[ \t]*\n/u;
const blockStart = /^ {0,3}(?:\$\$|\\\[)/u;
const blockStarts = /^ {0,3}(?:\$\$|\\\[)/gmu;
const lineStart = /^(?:\$|\\\()/u;
// A formula is no longer than this with its marks.
const longest = 2010;

// How many letters are looked at from the start of a formula: to its end, or to where it cannot go on.
const toItsEnd = (rest: string, end: RegExp): number => {
  const found = rest.slice(2, longest).search(end);
  return found === -1 ? Math.min(rest.length, longest) : found + 4;
};

const blockLength = (rest: string): number =>
  toItsEnd(rest, /^ {0,3}\$/u.test(rest) ? /\$\$|\n[ \t]*\n/u : /\\\]|\n[ \t]*\n/u);

// A reply that is being written may end in the middle of a formula. What is there of it would be drawn
// as lists and headings for a moment.
const isHalf = (rest: string, limits: ReadLimits): boolean => {
  const end = rest.search(emptyLine);
  limits.look(end === -1 ? rest.length : end);
  const begun = rest.trimStart();
  return end === -1 && !begun.slice(2).includes(begun.startsWith('$') ? '$$' : '\\]');
};

const tokenOf = (found: MathsFound | undefined): MathsToken | undefined =>
  found && { type: 'maths', ...found };

interface InLine {
  // Less than 0 if there is none.
  next: (rest: string) => number;
  find: (rest: string) => MathsToken | undefined;
  within: MathsInText['within'];
}

const inLine = (limits: ReadLimits): InLine => {
  let whole = '';
  // The next place where one may begin, kept so that the rest is not searched at each piece.
  let next = -1;
  return {
    next: (rest) => {
      const at = whole.length - rest.length;
      if (next < at) {
        const found = rest.search(/\$|\\\(/u);
        next = found === -1 ? Infinity : at + found;
      }
      return next === Infinity ? -1 : next - at;
    },
    find: (rest) => {
      const isStart = lineStart.test(rest);
      if (isStart) limits.look(toItsEnd(rest, rest.startsWith('$') ? /[$\n]/u : /\\\)/u));
      const before = whole.charAt(whole.length - rest.length - 1);
      return isStart ? tokenOf(lineMaths(rest, before)) : undefined;
    },
    within: (text, read) => {
      const outer = { whole, next };
      whole = text;
      next = -1;
      const made = read();
      ({ whole, next } = outer);
      return made;
    },
  };
};

// What `marked` needs to find formulas, each letter counted each time it is looked at.
export const mathsInText = (limits: ReadLimits): MathsInText => {
  const blockAt = (rest: string): MathsToken | { type: 'half'; raw: string } | undefined => {
    limits.look(blockLength(rest));
    const found = tokenOf(blockMaths(rest));
    if (found !== undefined || !limits.isWriting) return found;
    return isHalf(rest, limits) ? { type: 'half', raw: rest } : undefined;
  };
  const nextBlock = (rest: string): number | undefined => {
    const end = rest.search(emptyLine);
    const near = end === -1 ? rest : rest.slice(0, end + 1);
    limits.look(near.length);
    const starts = Array.from(near.matchAll(blockStarts), ({ index }) => index);
    return starts.find((index) => blockAt(rest.slice(index)) !== undefined);
  };
  const { next, find, within } = inLine(limits);
  return {
    extensions: {
      renderers: {},
      childTokens: {},
      block: [(rest) => (blockStart.test(rest) ? blockAt(rest) : undefined)],
      startBlock: [nextBlock],
      inline: [find],
      startInline: [next],
    },
    nextBlock,
    within,
  };
};
