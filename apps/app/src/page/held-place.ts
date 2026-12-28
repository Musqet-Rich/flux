const topOf = (element: Element): number => element.getBoundingClientRect().top;

export interface HeldPlace {
  // The one that is held, or nothing.
  element: () => Element | undefined;
  hold: (element?: Element) => void;
  // How far `box` was scrolled since `hold`, below 0 for up. Also if nothing is held.
  scrolled: () => number;
  // Puts it back where it was, but for what `box` was scrolled since.
  keep: () => void;
}

// One element in a box that scrolls, and where it was when it was taken hold of. What was scrolled
// since is taken into account, because a browser tells of a scroll late, also of one of ours, and
// what was written meanwhile has moved the element already.
export const heldPlace = (box: Element): HeldPlace => {
  let held: { element: Element; top: number } | undefined;
  // Where `box` was scrolled to when the element was at `top`.
  let at = box.scrollTop;

  const hold = (element?: Element): void => {
    held = element === undefined ? undefined : { element, top: topOf(element) };
    at = box.scrollTop;
  };
  return {
    element: () => held?.element,
    hold,
    scrolled: () => box.scrollTop - at,
    keep: () => {
      // One that is empty now is not shown, and has no place.
      if (held?.element.isConnected !== true || !held.element.hasChildNodes()) return;
      const { element } = held;
      const top = held.top - (box.scrollTop - at);
      const off = topOf(element) - top;
      // Less than one pixel is a rounding.
      if (Math.abs(off) < 1) return;
      // `box` counts from its end, see `chat/scroll-place.ts`.
      box.scrollTop = Math.min(0, box.scrollTop + off);
      // Where it was to be is kept, and not where it came to be, or the roundings would add up.
      held = { element, top };
      at = box.scrollTop;
    },
  };
};
