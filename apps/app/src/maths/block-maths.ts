import { isDoubtful } from './is-doubtful.ts';
import type { MathsFound } from './maths-found.ts';

// Neither goes over an empty line.
const dollars =
  /^ {0,3}\$\$((?:(?!\n[ \t]*\n)(?:\\[^]|[^\\$])){1,2000})\$\$[ \t]*(?:[.,][ \t]*)?(?:\n|$)/u;
const square = /^ {0,3}\\\[((?:(?!\\\]|\n[ \t]*\n)[^]){1,2000})\\\][ \t]*(?:[.,][ \t]*)?(?:\n|$)/u;
// `\[1\]` is rather a note, and `\[x\]` a box that is ticked.
const aNote = /^\s*(?:[\d,\s]*|\w)\s*$/u;

// The formula in lines of its own at the start of `rest`.
export const blockMaths = (rest: string): MathsFound | undefined => {
  const inDollars = dollars.exec(rest);
  const [raw, tex] = inDollars ?? square.exec(rest) ?? [];
  if (raw === undefined || tex === undefined || isDoubtful(tex)) return undefined;
  return inDollars === null && aNote.test(tex) ? undefined : { raw, tex: tex.trim() };
};
