// The messages scroll in a box that counts from its end (`flex-direction: column-reverse`): 0 is
// the end, and further up is below 0. So a chat opens at its end, and older messages put in at the
// top move nothing.

export interface ScrollBox {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

// Nearer than this is the end. A phone may stop at half a pixel.
const near = 8;

const isAtEnd = ({ scrollTop }: Pick<ScrollBox, 'scrollTop'>): boolean => scrollTop > -near;

// Older ones are asked for two screens before the operator gets there.
const isNearStart = ({ scrollTop, scrollHeight, clientHeight }: ScrollBox): boolean =>
  scrollHeight - clientHeight + scrollTop < 2 * clientHeight;

// Where to scroll to when what is being read has moved from `before` to `after`, so that it is
// where it was.
const kept = (scrollTop: number, before: number, after: number): number =>
  Math.min(0, scrollTop + after - before);

export const scrollPlace: {
  isAtEnd: typeof isAtEnd;
  isNearStart: typeof isNearStart;
  kept: typeof kept;
} = { isAtEnd, isNearStart, kept };
