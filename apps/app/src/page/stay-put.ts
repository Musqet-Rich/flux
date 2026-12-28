import { scrollPlace } from '../chat/scroll-place.ts';
import type { HeldPlace } from './held-place.ts';
import { heldPlace } from './held-place.ts';
import { whatIsRead } from './what-is-read.ts';

// Messages that come into sight on the way up get their real size just after the scroll. Until then
// what was read before is held, or they would push it out of sight and some would be skipped.
const isOnTheWayUp = (box: HTMLElement, { element, scrolled }: HeldPlace): boolean => {
  const top = element()?.getBoundingClientRect().top ?? Infinity;
  return scrolled() < 0 && !scrollPlace.isAtStart(box) && top < box.getBoundingClientRect().bottom;
};

// Keeps what is being read in `box` where it is while things grow, come or go below it in
// `column`. At the end it stays at the end. `nearStart` is called when the oldest come into reach.
// Gives back how to stop.
export const stayPut = (
  box: HTMLElement,
  column: HTMLElement,
  nearStart: () => void,
): (() => void) => {
  const held = heldPlace(box);
  const { element, hold, keep, scrolled } = held;
  const look = (): void => {
    if (scrollPlace.isNearStart(box)) nearStart();
    if (scrollPlace.isAtEnd(box)) {
      hold();
      return;
    }
    const { top } = box.getBoundingClientRect();
    const read = whatIsRead(column, top, scrollPlace.isAtStart(box));
    // With the same one the first measure stays, or the roundings would add up.
    if (read !== element()) hold(read);
  };
  const grew = (): void => {
    // Gone to the end, so what was held is not to be brought back.
    if (scrolled() === 0 || !scrollPlace.isAtEnd(box)) keep();
    look();
  };
  const moved = (): void => {
    if (!isOnTheWayUp(box, held)) {
      grew();
      return;
    }
    keep();
    if (scrollPlace.isNearStart(box)) nearStart();
  };
  // What the operator unfolds stays under the finger, at the end as well.
  const pressed = ({ target }: Event): void => {
    if (!(target instanceof Element)) return;
    const pressedOne = [...column.children].find((one) => one.contains(target));
    // The button for older ones goes up as they come in.
    if (pressedOne?.classList.contains('older') !== true) hold(pressedOne);
  };
  const grown = new ResizeObserver(grew);
  grown.observe(column);
  grown.observe(box);
  box.addEventListener('scroll', moved, { passive: true });
  column.addEventListener('click', pressed, { capture: true });
  return () => {
    grown.disconnect();
    box.removeEventListener('scroll', moved);
    column.removeEventListener('click', pressed, { capture: true });
  };
};
