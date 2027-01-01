// What is there as a word and not as maths: `\text{if}`, `\begin{cases}`.
const words =
  /\\(?:text|textrm|textbf|textit|mbox|mathrm|mathbf|mathsf|mathtt|mathit|operatorname\*?|begin|end|tag|label)\s*\{[^{}]*\}(?:\{[clr|\s]*\})?/gu;

// A formula with `instead` where it has words that are meant as words.
export const withoutWords = (tex: string, instead: string): string =>
  tex.replaceAll(words, instead);
