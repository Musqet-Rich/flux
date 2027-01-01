import address from '@fontsource/noto-sans-math/files/noto-sans-math-math-400-normal.woff2?url';
import { useEffect } from 'react';

import { fontAgain } from '../maths/font-again.ts';
import loadMaths from 'again:../maths/make-maths.ts';
import type { MathsNode } from '../maths/maths-node.ts';
import { mathsShelf } from '../maths/maths-shelf.ts';
import { useWatched } from './useWatched.ts';

// In a file of its own, with Temml (ADR 0073): a page without a formula never asks for it.
const shelf = mathsShelf(loadMaths);
const askForFont = fontAgain(() => document.fonts, address);

// A formula as it is to be drawn. Nothing until that can be done, or if it cannot.
export const useMaths = (tex: string, isBlock: boolean): MathsNode | undefined => {
  const isReady = useWatched(shelf.isReady);
  useEffect(() => {
    shelf.prepare();
    askForFont();
  }, []);
  return isReady ? shelf.take(tex, isBlock) : undefined;
};
