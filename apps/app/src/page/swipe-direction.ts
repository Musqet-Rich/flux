export interface Point {
  x: number;
  y: number;
}

// Where the browser itself takes a swipe.
const edge = 24;
const far = 60;

// Which way a finger went, if it was a swipe to the side and not a scroll or a tap.
export const swipeDirection = (
  from: Point,
  to: Point,
  width: number,
): 'left' | 'right' | undefined => {
  if (from.x <= edge || from.x >= width - edge) return undefined;
  const x = to.x - from.x;
  if (Math.abs(x) < far || Math.abs(x) < 2 * Math.abs(to.y - from.y)) return undefined;
  return x > 0 ? 'right' : 'left';
};
