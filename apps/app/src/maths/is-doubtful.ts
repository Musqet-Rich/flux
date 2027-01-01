import { withoutWords } from './without-words.ts';

// Words below or above a letter: E_{kinetic}, F_{net force}.
const inIndex = /[_^]\s*\{\s*[A-Za-z]+(?:\s+[A-Za-z]+)*\s*\}/gu;
// Two letters or more: \n, \w and \d are of a shell or a pattern as often as of maths.
const command = /\\[A-Za-z]{2,}/u;
// As sure a sign as a command, after one letter. In a shell a name stands there: FILE_{NAME}.
const named = /(?<![A-Za-z\\])[A-Za-z][_^]\{\s*[A-Za-z]{2,}(?:\s+[A-Za-z]+)*\s*\}/u;
const twoWords = /(?<![A-Za-z])[A-Za-z]{2,}\s+[A-Za-z]{2,}/u;
// As in `n mod 2`. Right after an operator it is rather a product: `F = ma`.
const wordLater = /(?<![-+=<>*/\s])\s+[A-Za-z]{2,}(?![A-Za-z(])/u;
// The name of something in a shell. One letter with one below it is `x_i`.
const aName = /^\s*(?![A-Za-z]_[A-Za-z]\s*$)[A-Za-z_]{2,}\s*$/u;

// Whether this is rather money, code or a sentence than maths, whatever marks are around it. Then it
// stays the text that it was.
export const isDoubtful = (tex: string): boolean => {
  if (/[£€¥`]/u.test(tex) || !/[\p{L}\p{N}]/u.test(tex)) return true;
  // To TeX a comment begins here: `50%` would be drawn as 50.
  if (tex.replaceAll(/\\[^]/gu, '').includes('%')) return true;
  const bare = withoutWords(tex, ' ~ ')
    .replaceAll(inIndex, ' ~ ')
    .replaceAll(/\\[A-Za-z]+/gu, ' ~ ');
  if (command.test(tex) || named.test(tex)) return twoWords.test(bare);
  return /[A-Za-z]{4,}/u.test(bare) || wordLater.test(bare) || aName.test(tex);
};
