import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// How long the mouse rests on a button first, in milliseconds.
const rest = 400;
const margin = 6;

// The words on it, without those that only a screen reader gets.
const wordsOf = (button: HTMLElement): string => {
  const copy = document.createElement('div');
  copy.append(button.cloneNode(true));
  for (const one of copy.querySelectorAll('.unseen')) one.remove();
  return copy.textContent.trim();
};

// What to say of it: its name, unless that can be read on it. `data-tip` says something else.
const tipOf = (button: HTMLElement): string | undefined => {
  const { tip } = button.dataset;
  const name = button.getAttribute('aria-label') ?? '';
  const words = wordsOf(button);
  const isRead = words !== '' && (name.startsWith(words) || words.startsWith(name));
  return tip ?? (isRead || name === '' ? undefined : name);
};

// Below it, or above it if there is no room.
const place = (tip: HTMLElement, button: HTMLElement): void => {
  const at = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = tip;
  const middle = at.left + at.width / 2 - width / 2;
  const below = at.bottom + margin;
  const top = below + height > innerHeight ? at.top - margin - height : below;
  tip.style.left = `${String(Math.max(margin, Math.min(middle, innerWidth - width - margin)))}px`;
  tip.style.top = `${String(Math.max(margin, top))}px`;
};

const buttonAt = ({ target }: Event): HTMLElement | null =>
  target instanceof Element ? target.closest('button') : null;

const draw = (tip: HTMLElement, button: HTMLElement, text: string): void => {
  tip.textContent = text;
  // Once more, so that it lies over a window that was opened since.
  tip.hidePopover();
  tip.showPopover();
  place(tip, button);
};

// Whether it is no longer where it was, by more than a rounding.
const isElsewhere = (button: HTMLElement, { left, top }: DOMRect): boolean => {
  const now = button.getBoundingClientRect();
  return Math.abs(now.left - left) > 1 || Math.abs(now.top - top) > 1;
};

// What changes a name or takes a button away.
const watched = {
  subtree: true,
  childList: true,
  characterData: true,
  attributeFilter: ['aria-label', 'data-tip'],
};

interface Named {
  // What brought the name up, or nothing while there is none.
  by: () => By | undefined;
  isIn: (around: Node) => boolean;
  show: (button: HTMLElement, by: By) => void;
  // The same once the mouse has rested on it.
  showSoon: (button: HTMLElement) => void;
  hide: () => void;
}
type By = 'mouse' | 'keyboard';

// The name that is up, for as long as its button is there and is called that.
const namedBy = (tip: HTMLElement): Named => {
  let now: { button: HTMLElement; by: By; at: DOMRect } | undefined;
  let waits: ReturnType<typeof setTimeout> | undefined;
  const hide = (): void => {
    clearTimeout(waits);
    now = undefined;
    changes.disconnect();
    tip.hidePopover();
  };
  const show = (button: HTMLElement, by: By): void => {
    const text = button.isConnected ? tipOf(button) : undefined;
    if (text === undefined) {
      hide();
      return;
    }
    now = { button, by, at: button.getBoundingClientRect() };
    draw(tip, button, text);
    changes.observe(document, watched);
  };
  // A button can go, move or come to do something else while nobody moves. A chat that grows from its end
  // moves it without a scroll, and not every browser says so when one that is taken out had the keyboard.
  const changes = new MutationObserver(() => {
    if (now === undefined) return;
    const { button, by, at } = now;
    const isLeft = by === 'keyboard' && document.activeElement !== button;
    if (isLeft || isElsewhere(button, at)) hide();
    else if (!button.isConnected || tipOf(button) !== tip.textContent) show(button, by);
  });
  return {
    by: () => now?.by,
    isIn: (around) => now !== undefined && around.contains(now.button),
    show,
    showSoon: (button) => {
      waits = setTimeout(show, rest, button, 'mouse');
    },
    hide,
  };
};

// The keys that take the keyboard from one button to another.
const moves = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

// What the keyboard does to the name.
const listenToKeys = (named: Named, all: AddEventListenerOptions): void => {
  let isMoved = false;
  const pressed = ({ key }: KeyboardEvent): void => {
    isMoved = moves.has(key);
    if (['Escape', 'Enter', ' '].includes(key)) named.hide();
  };
  // By a move with the keyboard only: a press of the mouse moves it too, as a window opens.
  const focused = (event: FocusEvent): void => {
    named.hide();
    const button = buttonAt(event);
    if (isMoved && button?.matches(':focus-visible') === true) named.show(button, 'keyboard');
  };
  const touched = (): void => {
    isMoved = false;
  };
  document.addEventListener('keydown', pressed, all);
  document.addEventListener('pointerdown', touched, all);
  document.addEventListener('focusin', focused, all);
  document.addEventListener('focusout', named.hide, all);
};

// What the mouse does to it.
const listenToMouse = (named: Named, all: AddEventListenerOptions): void => {
  let mouse = '';
  const entered = (event: PointerEvent): void => {
    const button = buttonAt(event);
    const { relatedTarget: from, pointerType, clientX, clientY } = event;
    const isInside = from instanceof Node && button?.contains(from) === true;
    if (pointerType !== 'mouse' || isInside) return;
    const now = `${String(clientX)} ${String(clientY)}`;
    // The page moved below a mouse that lies still. That says nothing of whoever uses the keyboard.
    if (now === mouse && named.by() === 'keyboard') return;
    mouse = now;
    named.hide();
    if (button !== null) named.showSoon(button);
  };
  // A chat that scrolls does not move a button above it. Only what moves the button takes the name away.
  const scrolled = ({ target }: Event): void => {
    if (target instanceof Node && named.isIn(target)) named.hide();
  };
  document.addEventListener('pointerover', entered, all);
  document.addEventListener('scroll', scrolled, all);
  document.addEventListener('pointerdown', named.hide, all);
  // Of the window alone: caught on its way down, it would tell of each element in it.
  document.documentElement.addEventListener('pointerleave', named.hide, { ...all, capture: false });
};

// Until the signal comes.
const listen = (tip: HTMLElement, signal: AbortSignal): void => {
  const named = namedBy(tip);
  const all = { signal, capture: true, passive: true };
  listenToMouse(named, all);
  listenToKeys(named, all);
  signal.addEventListener('abort', named.hide);
};

// Shows the name of a button with an icon while the mouse rests on it or the keyboard is at it. One for
// the whole page, which no button has to ask for. With a finger there is none.
export const useTip = (): RefObject<HTMLDivElement | null> => {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const gone = new AbortController();
    if (element.current !== null) listen(element.current, gone.signal);
    return () => {
      gone.abort();
    };
  }, []);
  return element;
};
