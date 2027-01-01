import { isDoubtful } from './is-doubtful.ts';
import { isLikely } from './is-likely.ts';
import { isPattern } from './is-pattern.ts';
import type { MathsFound } from './maths-found.ts';

// What may stand right before and right after a formula. Some scripts have no spaces.
const mayPrecede =
  /^$|[\s([{"'\-–—*_|,;:>“‘„«…]|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}，。、：（「]/u;
const mayFollow =
  /^(?:$|[\s.,;:!?)\]}"'\-–—*_|”’“»…]|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}，。、；：）」！？])/u;
// The n-th, and more than one x. Not after a quote, where a shell or a pattern is as likely.
const ending = /^(?:st|nd|rd|th|s)(?![\p{L}\p{N}_])/u;
const mayEnd = (tex: string, before: string, after: string): boolean =>
  /^[A-Za-z]$/u.test(tex.trim()) && !/["'“‘]/u.test(before) && ending.test(after);

const round = /^\\\(((?:(?!\\\)|\n[ \t]*\n)[^]){1,2000})\\\)/u;
const one = /^\$(?![\s$])((?:\\[^\n]|[^\\$\n]){1,2000})(?<!\s)\$(?!\$)/u;
const two = /^\$\$(?![\s$])((?:\\[^\n]|[^\\$\n]){1,2000})(?<!\s)\$\$(?!\$)/u;

// The formula in a sentence at the start of `rest`, with the letter that is before it.
export const lineMaths = (rest: string, before: string): MathsFound | undefined => {
  if (!mayPrecede.test(before)) return undefined;
  const isRound = rest.startsWith('\\');
  const [raw, tex] = (isRound ? round.exec(rest) : (two.exec(rest) ?? one.exec(rest))) ?? [];
  if (raw === undefined || tex === undefined) return undefined;
  const after = rest.slice(raw.length);
  if (!mayFollow.test(after) && !mayEnd(tex, before, after)) return undefined;
  if (isDoubtful(tex)) return undefined;
  const isMaths = isRound
    ? !/^["']/u.test(after) && !isPattern(tex, before, after)
    : isLikely(tex, before);
  return isMaths ? { raw, tex: tex.trim() } : undefined;
};
