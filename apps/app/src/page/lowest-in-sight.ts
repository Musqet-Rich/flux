import { firstAt } from './first-at.ts';
import { shownFrom } from './shown-from.ts';

// The lowest message in `column` of which something is seen between `top` and `bottom`, if any is.
export const lowestInSight = (
  { children }: Element,
  { top, bottom }: Pick<DOMRect, 'top' | 'bottom'>,
): Element | undefined => {
  const topOf = (at: number): number =>
    children[shownFrom(children, at)]?.getBoundingClientRect().top ?? Infinity;
  let at = (firstAt(children.length, topOf, bottom) ?? children.length) - 1;
  while (at >= 0 && children[at]?.classList.contains('item') !== true) at -= 1;
  const lowest = children[at];
  return lowest !== undefined && lowest.getBoundingClientRect().bottom > top ? lowest : undefined;
};
