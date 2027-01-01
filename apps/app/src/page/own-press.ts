// Further than this a finger moves only to scroll or to select, in pixels, and longer it rests only for
// a long press, in milliseconds.
const near = 10;
// With a mouse over code, whose text can be selected, less than that is a drag (`CodeSpan.tsx`).
const nearOnCode = 4;
const long = 500;
// The browser says of a click just after the finger is up, on a slow phone a tenth of a second later.
const clickIsIn = 300;

interface Press {
  button: HTMLElement;
  // What it would do.
  about: string;
  // Where it stood.
  place: DOMRect;
  down: PointerEvent;
  // When the finger was up again.
  up?: number;
}

const reachOf = (button: Element, { pointerType }: PointerEvent): number =>
  pointerType === 'mouse' && button.matches('[data-code]') ? nearOnCode : near;

const isOff = (button: Element): boolean =>
  button.matches(':disabled, [aria-disabled="true"], [inert] *') || !button.isConnected;

// Under a window that came up a button stays where it was, and the press is not for it any more.
const hasMoved = (button: Element, { x, y }: DOMRect): boolean => {
  const now = button.getBoundingClientRect();
  return Math.hypot(now.x - x, now.y - y) >= 1;
};

const isOn = (
  { left, right, top, bottom }: DOMRect,
  { clientX: x, clientY: y }: MouseEvent,
): boolean => x >= left && x <= right && y >= top && y <= bottom;

// All that is said where it stands. A button that has a `data-press`, which says what it does, does not
// need that, as the words beside it may change all the time.
const aboutIn = (column: Element, button: HTMLElement): string => {
  const { press: own } = button.dataset;
  const row = [...column.children].find((one) => one.contains(button));
  const about = own === undefined ? row?.textContent : `${own} ${button.textContent}`;
  return `${button.getAttribute('aria-label') ?? ''} ${about ?? ''}`;
};

// A press belongs to the button in `column` that the finger went down on. If that one moved before the
// finger was up, as the chat grows or a turn ends, the browser clicks what is there by then, or
// nothing. Then this button is pressed in its place, unless it says something else by now. Without a
// finger, as from a keyboard or a screen reader, all is as the browser has it. Gives back how to stop.
export const ownPress = (column: Element): (() => void) => {
  let press: Press | undefined;
  const drop = (): void => {
    press = undefined;
  };
  const down = (event: Event): void => {
    drop();
    if (!(event instanceof PointerEvent) || !event.isPrimary || event.button !== 0) return;
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('button, a, [role="button"]')
        : null;
    if (button === null || !column.contains(button) || isOff(button)) return;
    const place = button.getBoundingClientRect();
    press = { button, about: aboutIn(column, button), place, down: event };
  };
  const up = (event: PointerEvent): void => {
    if (press === undefined || event.pointerId !== press.down.pointerId) return;
    const { button, place, down: first } = press;
    const { clientX, clientY, timeStamp } = first;
    const way = Math.hypot(event.clientX - clientX, event.clientY - clientY);
    // It is called off by sliding off it. The browser also takes a finger that came down just beside it.
    const isOffIt = isOn(place, first) && !isOn(place, event);
    if (way > reachOf(button, first) || isOffIt || event.timeStamp - timeStamp > long) drop();
    else press.up = event.timeStamp;
  };
  const clicked = (event: MouseEvent): void => {
    if (!event.isTrusted || press?.up === undefined) return;
    const { button, about, place, up: since } = press;
    drop();
    if (event.timeStamp - since > clickIsIn) return;
    if (event.target instanceof Node && button.contains(event.target)) return;
    if (isOff(button) || aboutIn(column, button) !== about) return;
    if (!hasMoved(button, place)) return;
    event.preventDefault();
    event.stopPropagation();
    button.click();
  };
  const over = new AbortController();
  const heard = { capture: true, signal: over.signal };
  // Also beside the chat, as the press before is over then.
  addEventListener('pointerdown', down, heard);
  addEventListener('pointerup', up, heard);
  addEventListener('click', clicked, heard);
  for (const other of ['pointercancel', 'contextmenu', 'wheel', 'keydown'])
    addEventListener(other, drop, heard);
  return () => {
    over.abort();
  };
};
