import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

export interface VisiblePart {
  top: number;
  height: number;
}

type Viewport = Pick<
  VisualViewport,
  'offsetTop' | 'height' | 'scale' | 'addEventListener' | 'removeEventListener'
>;

// The part of the page that the keyboard of a phone leaves free. Some browsers lay the keyboard
// over the page and say so only here. Nothing while the operator has zoomed in: the page then stays
// as it is.
export const visiblePart = (viewport: Viewport | null): Watched<VisiblePart | null> => {
  const part = watched<VisiblePart | null>(null);
  const look = (): void => {
    if (viewport === null) return;
    const { offsetTop: top, height, scale } = viewport;
    const before = part.now();
    if (scale !== 1) part.set(null);
    else if (before?.top !== top || before.height !== height) part.set({ top, height });
  };
  look();
  viewport?.addEventListener('resize', look);
  viewport?.addEventListener('scroll', look);
  return { now: part.now, watch: part.watch };
};
