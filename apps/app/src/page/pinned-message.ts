import { scrollPlace } from '../chat/scroll-place.ts';
import type { HeldPlace } from './held-place.ts';

// What the operator does to scroll or press.
const acts = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
// Of our own, from a message that is to stay in sight.
const name = 'flux-sought';

const isInSight = (box: Element, element: Element | undefined): boolean => {
  const { top, bottom } = box.getBoundingClientRect();
  const its = element?.getBoundingClientRect();
  return its !== undefined && its.bottom > its.top && its.bottom > top && its.top < bottom;
};

// Says that this message is where it is to stay.
const pin = (message: Element): void => {
  message.dispatchEvent(new CustomEvent(name, { bubbles: true }));
};

// The message in `box` that the operator was led to. All that comes into sight with it gets its real
// size only then, so it is held, and nothing else, until the operator does something.
const follow = (
  box: HTMLElement,
  { element, hold, keep, scrolled }: HeldPlace,
): { keep: () => boolean; stop: () => void } => {
  let isOn = false;
  let wanted = 0;
  const pinned = ({ target }: Event): void => {
    if (!(target instanceof Element)) return;
    hold(target);
    wanted = target.getBoundingClientRect().top;
    isOn = true;
  };
  // What is above became smaller, and the browser went down with the start of it. Nobody scrolls down
  // and is at the start then.
  const wasPushed = (): boolean => scrolled() > 0 && scrollPlace.isAtStart(box);
  const putBack = (message: Element): void => {
    box.scrollTop += message.getBoundingClientRect().top - wanted;
    hold(message);
  };
  const drop = (): void => {
    isOn = false;
  };
  box.addEventListener(name, pinned);
  for (const act of acts) box.addEventListener(act, drop, { passive: true });
  return {
    // Keeps it where it is. Says whether there is one.
    keep: () => {
      if (!isOn) return false;
      const message = element();
      if (message && wasPushed()) putBack(message);
      else keep();
      // Scrolled away in some other way, as with the bar at the side.
      isOn = isInSight(box, element());
      return isOn;
    },
    stop: () => {
      box.removeEventListener(name, pinned);
      for (const act of acts) box.removeEventListener(act, drop);
    },
  };
};

export const pinnedMessage: { pin: typeof pin; follow: typeof follow } = { pin, follow };
