import { isPaired } from './is-paired.ts';

// Whether what stands between `\(` and `\)` is a group of grep or sed, or of `find`, and no maths.
export const isPattern = (tex: string, before: string, after: string): boolean =>
  /^[\d\s]*$/u.test(tex) ||
  /\[(?:a-z|A-Z|0-9)|(?:^|\s)-[oa](?:\s|$)/u.test(tex) ||
  /^\*(?!\*)/u.test(after) ||
  (tex.split('\\|').length - 1) % 2 === 1 ||
  /[.\]][*+?]|\[\^|(?<!\^)[*+]$|^\^|\\[1-9<>]/u.test(tex.trim()) ||
  !isPaired(tex, before);
