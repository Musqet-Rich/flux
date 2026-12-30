import { scrollPlace } from '../chat/scroll-place.ts';
import type { HeldPlace } from './held-place.ts';
import { heldPlace } from './held-place.ts';
import { lowestInSight } from './lowest-in-sight.ts';
import { pinnedMessage } from './pinned-message.ts';
import { whatIsRead } from './what-is-read.ts';

// What the operator pressed. Not the button for older ones, which goes up as they come in.
const pressedIn = (column: Element, target: EventTarget | null): Element | undefined => {
  if (!(target instanceof Element)) return undefined;
  const pressed = [...column.children].find((one) => one.contains(target));
  return pressed?.classList.contains('older') === true ? undefined : pressed;
};

// Messages that come into sight on the way up get their real size just after the scroll. The lowest
// one was in sight before, so it is the one to hold then, or those above would push it away and
// some would be skipped.
const lowestOnTheWayUp = (
  box: HTMLElement,
  column: HTMLElement,
  { scrolled, keep }: HeldPlace,
): Element | undefined => {
  if (scrolled() >= 0 || scrollPlace.isAtStart(box)) return undefined;
  keep();
  return lowestInSight(column, box.getBoundingClientRect());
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
  const pinned = pinnedMessage.follow(box, held);
  const look = (): void => {
    if (scrollPlace.isNearStart(box)) nearStart();
    const { top } = box.getBoundingClientRect();
    const isEnd = scrollPlace.isAtEnd(box);
    const read = isEnd ? undefined : whatIsRead(column, top, scrollPlace.isAtStart(box));
    // With the same one the first measure stays, or the roundings would add up.
    if (isEnd || read !== element()) hold(read);
  };
  const grew = (): void => {
    if (pinned.keep()) return;
    // Gone to the end, so what was held is not to be brought back.
    if (scrolled() === 0 || !scrollPlace.isAtEnd(box)) keep();
    look();
  };
  const moved = (): void => {
    if (pinned.keep()) return;
    const lowest = lowestOnTheWayUp(box, column, held);
    if (lowest === undefined) grew();
    else {
      hold(lowest);
      if (scrollPlace.isNearStart(box)) nearStart();
    }
  };
  // What the operator unfolds stays under the finger, at the end as well.
  const pressed = ({ target }: Event): void => {
    const one = pressedIn(column, target);
    if (one !== undefined) hold(one);
  };
  const grown = new ResizeObserver(grew);
  grown.observe(column);
  grown.observe(box);
  box.addEventListener('scroll', moved, { passive: true });
  column.addEventListener('click', pressed, { capture: true });
  return () => {
    grown.disconnect();
    pinned.stop();
    box.removeEventListener('scroll', moved);
    column.removeEventListener('click', pressed, { capture: true });
  };
};
