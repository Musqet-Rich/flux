import { isPaired } from './is-paired.ts';
import { withoutWords } from './without-words.ts';

const badStart = /^(?:[/)\]},.;:?!*@%&_']|\|\^)/u;
const badEnd = /(?:[-+*/=<>,([{]|[^\\]&)$/u;
// x^* and H^+ are common, and end in it.
const starred = /[^\s^_][_^][-+*]$/u;

// Whether what stands between two `$` is maths, as every shell, price list and pattern has that mark
// too. `before`: the letter before the first.
export const isLikely = (tex: string, before: string): boolean =>
  !badStart.test(tex) &&
  (starred.test(tex) || !badEnd.test(tex)) &&
  !/"|==|&&|\|\|/u.test(withoutWords(tex, '')) &&
  isPaired(tex, before);
