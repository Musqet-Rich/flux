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

// As far up as it goes. A browser gives whole numbers for the heights, each rounded, and stops up to
// two pixels short of what they say.
const isAtStart = ({ scrollTop, scrollHeight, clientHeight }: ScrollBox): boolean =>
  scrollHeight - clientHeight + scrollTop < 2;

export const scrollPlace: {
  isAtEnd: typeof isAtEnd;
  isNearStart: typeof isNearStart;
  isAtStart: typeof isAtStart;
} = { isAtEnd, isNearStart, isAtStart };
