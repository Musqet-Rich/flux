import type { MathsNode } from './maths-node.ts';

// What stands in each of these is not beside the next one, so letters in them are no word.
const apart: ReadonlySet<string> = new Set([
  'mfrac',
  'mroot',
  'msub',
  'msup',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'mmultiscripts',
  'mtable',
]);
// "Applied to", which is no sign.
const applied = /\u2061/gu;

// What is hidden, in the order it is read, with a dot for each thing that is seen.
const hiddenIn = ({ name, children }: MathsNode, isHidden: boolean): string => {
  const isNowHidden = isHidden || name === 'mphantom';
  const texts = children.map((child) => {
    if (typeof child !== 'string') return hiddenIn(child, isNowHidden);
    const text = child.replaceAll(applied, '');
    if (!isNowHidden) return text === '' ? '' : '·';
    return name === 'mtext' && text.trim() !== '' ? `"${text}"` : text;
  });
  return texts.join(apart.has(name) ? ' ' : '');
};

// A text, two letters side by side, or a number of two digits or more that is not all 0.
const more = /"|\p{L}\p{M}*\p{L}|(?<!\p{N})(?!0+(?!\p{N}))\p{N}{2}/u;

// Whether a formula keeps something from the reader that is more than the room of a sign, however it is put
// there. `\phantom{-}`, `\phantom{00}` before a shorter number and `\vphantom{\frac{a}{b}}` are usual.
export const hidesWords = (formula: MathsNode): boolean => more.test(hiddenIn(formula, false));
