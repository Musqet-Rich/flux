import temml from 'temml/temml.js';

import type { MathsNode } from './maths-node.ts';
import { ownMaths } from './own-maths.ts';

// Its name begins so because its makers do not promise to keep it: hence the exact pin in package.json.
const { __renderToMathMLTree: makeTree } = temml;

// A formula as we draw it, or nothing if it cannot be read or has something that we do not draw.
// `isBlock`: in a line of its own. This file brings Temml with it, so it is loaded only for maths.
export const makeMaths = (tex: string, isBlock: boolean): MathsNode | undefined => {
  try {
    // New options each time, as Temml keeps what a formula sets in them.
    const tree = makeTree(tex, {
      displayMode: isBlock,
      throwOnError: true,
      trust: false,
      maxSize: [10, 10],
    });
    return ownMaths(tree);
  } catch {
    return undefined;
  }
};
