// Where `key` leads in a box that counts from its end, if it is one that goes further than a line.
const placeOf = (
  { key, metaKey }: KeyboardEvent,
  { scrollTop, scrollHeight, clientHeight }: Element,
): number | undefined => {
  // A little of the page before stays in sight.
  const page = clientHeight * 0.875;
  if (key === 'Home' || (metaKey && key === 'ArrowUp')) return -scrollHeight;
  if (key === 'End' || (metaKey && key === 'ArrowDown')) return 0;
  if (key === 'PageUp') return scrollTop - page;
  return key === 'PageDown' ? Math.min(0, scrollTop + page) : undefined;
};

// In a browser a block of code that scrolls can have the focus too, and then the keys are its own.
const isForBox = ({ target }: Event, box: Element): boolean =>
  target === box || (target instanceof Element && target.matches('button, a, [tabindex]'));

// Home, End and the page keys go through `box` in one go. A browser would glide, and stops half way
// when `stayPut` puts something back in its place meanwhile. Gives back how to stop.
export const jumpKeys = (box: HTMLElement): (() => void) => {
  const pressed = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.shiftKey || !isForBox(event, box)) return;
    const place = placeOf(event, box);
    if (place === undefined) return;
    event.preventDefault();
    box.scrollTop = place;
  };
  box.addEventListener('keydown', pressed);
  return () => {
    box.removeEventListener('keydown', pressed);
  };
};
