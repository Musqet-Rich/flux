import { scrollPlace } from '../chat/scroll-place.ts';
import { firstAt } from './first-at.ts';

const topOf = (element: Element): number => element.getBoundingClientRect().top;

// Keeps what is being read in `box` where it is while things grow, come or go below it in
// `column`. At the end it stays at the end. `nearStart` is called when the oldest come into reach.
// Gives back how to stop.
export const stayPut = (
  box: HTMLElement,
  column: HTMLElement,
  nearStart: () => void,
): (() => void) => {
  let held: { element: Element; top: number } | null = null;

  const hold = (element?: Element): void => {
    held = element === undefined ? null : { element, top: topOf(element) };
  };
  const look = (): void => {
    if (scrollPlace.isNearStart(box)) nearStart();
    if (scrollPlace.isAtEnd(box)) {
      hold();
      return;
    }
    const { children } = column;
    const endOf = (at: number): number => children[at]?.getBoundingClientRect().bottom ?? 0;
    const at = firstAt(children.length, endOf, topOf(box));
    hold(at === undefined ? undefined : children[at]);
  };
  // What the operator unfolds stays under the finger, at the end as well.
  const pressed = ({ target }: Event): void => {
    if (target instanceof Element) hold([...column.children].find((one) => one.contains(target)));
  };
  const grown = new ResizeObserver(() => {
    if (held?.element.isConnected === true) {
      const next = scrollPlace.kept(box.scrollTop, held.top, topOf(held.element));
      if (next !== box.scrollTop) box.scrollTop = next;
    }
    look();
  });
  grown.observe(column);
  grown.observe(box);
  box.addEventListener('scroll', look, { passive: true });
  column.addEventListener('click', pressed, { capture: true });
  return () => {
    grown.disconnect();
    box.removeEventListener('scroll', look);
    column.removeEventListener('click', pressed, { capture: true });
  };
};
