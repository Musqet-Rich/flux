// Further than this a finger moves only to scroll or to select, in pixels, and longer it rests only for
// a long press, in milliseconds.
const near = 10;
const long = 500;
// The browser says of a click just after the finger is up, on a slow phone a tenth of a second later.
const clickIsIn = 300;

interface Press {
  button: Element;
  // All that is said where it stands.
  about: string;
  down: PointerEvent;
  // When the finger was up again.
  up?: number;
}

const isOff = (button: Element): boolean =>
  button.matches(':disabled, [aria-disabled="true"]') || !button.isConnected;

// A press belongs to the button in `column` that the finger went down on. If that one moved before the
// finger was up, as the chat grows or a turn ends, the browser clicks what is there by then, or
// nothing. Then this button is pressed in its place, unless it says something else by now. Without a
// finger, as from a keyboard or a screen reader, all is as the browser has it. Gives back how to stop.
export const ownPress = (column: Element): (() => void) => {
  let press: Press | undefined;
  const aboutOf = (button: Element): string =>
    [...column.children].find((one) => one.contains(button))?.textContent ?? '';
  const drop = (): void => {
    press = undefined;
  };
  const down = (event: Event): void => {
    drop();
    if (!(event instanceof PointerEvent) || !event.isPrimary || event.button !== 0) return;
    const button = event.target instanceof Element ? event.target.closest('button, a') : null;
    if (button !== null && !isOff(button)) press = { button, about: aboutOf(button), down: event };
  };
  const up = (event: PointerEvent): void => {
    if (press === undefined) return;
    const { clientX, clientY, timeStamp } = press.down;
    const way = Math.hypot(event.clientX - clientX, event.clientY - clientY);
    if (way > near || event.timeStamp - timeStamp > long) drop();
    else press.up = event.timeStamp;
  };
  const clicked = (event: MouseEvent): void => {
    if (!event.isTrusted || press?.up === undefined) return;
    const { button, about, up: since } = press;
    drop();
    if (event.timeStamp - since > clickIsIn) return;
    if (event.target instanceof Node && button.contains(event.target)) return;
    if (!(button instanceof HTMLElement) || isOff(button) || aboutOf(button) !== about) return;
    event.preventDefault();
    event.stopPropagation();
    button.click();
  };
  const over = new AbortController();
  const heard = { capture: true, signal: over.signal };
  column.addEventListener('pointerdown', down, heard);
  addEventListener('pointerup', up, heard);
  addEventListener('click', clicked, heard);
  for (const other of ['pointercancel', 'contextmenu', 'wheel', 'keydown'])
    addEventListener(other, drop, heard);
  return () => {
    over.abort();
  };
};
