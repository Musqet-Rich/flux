// What Temml itself makes of a formula, before we look at it. Not a test itself.
import type { TemmlNode } from 'temml/temml.js';
import temml from 'temml/temml.js';

const { __renderToMathMLTree: makeTree } = temml;

const readTree = (tex: string): TemmlNode | undefined => {
  try {
    return makeTree(tex, {
      displayMode: true,
      throwOnError: true,
      trust: false,
      maxSize: [10, 10],
    });
  } catch {
    return undefined;
  }
};

export const temmlTree = {
  isRead: (tex: string): boolean => readTree(tex) !== undefined,
  // How many elements and texts it has, and how often this letter is in it.
  countIn: (tex: string, letter: string): { things: number; letters: number } => {
    let things = 0;
    let letters = 0;
    const waiting = [readTree(tex)];
    while (waiting.length > 0) {
      const node = waiting.pop();
      things += 1;
      letters += (node?.text ?? '').split(letter).length - 1;
      waiting.push(...(node?.children ?? []));
    }
    return { things, letters };
  },
};
