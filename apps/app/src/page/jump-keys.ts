// As far as an arrow goes in a browser.
const line = 40;

// Where `key` leads in a box that counts from its end, if it is one that scrolls.
const placeOf = (
  { key, metaKey, shiftKey }: KeyboardEvent,
  { scrollTop, scrollHeight, clientHeight }: Element,
): number | undefined => {
  // A little of the page before stays in sight.
  const page = clientHeight * 0.875;
  if (key === 'Home' || (metaKey && key === 'ArrowUp')) return -scrollHeight;
  if (key === 'End' || (metaKey && key === 'ArrowDown')) return 0;
  if (key === 'PageUp' || (key === ' ' && shiftKey)) return scrollTop - page;
  if (key === 'PageDown' || key === ' ') return Math.min(0, scrollTop + page);
  if (key === 'ArrowUp') return scrollTop - line;
  return key === 'ArrowDown' ? Math.min(0, scrollTop + line) : undefined;
};

// In a browser a block of code that scrolls can have the focus too, and then the keys are its own.
// Space presses a button.
const isForBox = ({ target, key }: KeyboardEvent, box: Element): boolean =>
  target === box ||
  (target instanceof Element &&
    target.matches(key === ' ' ? 'a, [tabindex]:not([role="button"])' : 'button, a, [tabindex]'));

// The keys that scroll go through `box` in one go. A browser would glide, and stops half way
// when `stayPut` puts something back in its place meanwhile. Gives back how to stop.
export const jumpKeys = (box: HTMLElement): (() => void) => {
  const pressed = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || !isForBox(event, box)) return;
    if (event.shiftKey && event.key !== ' ') return;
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
