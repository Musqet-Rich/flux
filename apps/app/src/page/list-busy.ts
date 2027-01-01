import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// So long after the last press or key the operator is done, in milliseconds.
const quiet = 3000;
// No press lasts longer than this without a move, or the browser never said that it was over.
const longest = 10_000;
// The list with the windows for one of its rows, and the search. Not the buttons beside it, such as New.
const places = '.left .scroll, dialog.search';

const lifts = ['touchend', 'touchcancel'];
const signs = ['keydown', 'input', 'wheel', 'touchmove'];

interface ListBusy {
  isBusy: Watched<boolean>;
  // Listens until the answer is called.
  follow: (page: Document) => () => void;
  // It is over already.
  rest: () => void;
}

const isInList = ({ target }: Event): boolean =>
  target instanceof Element && target.closest(places) !== null;

interface Waiting extends Pick<ListBusy, 'isBusy' | 'rest'> {
  isDown: () => boolean;
  // Begins the wait anew, with a finger down or not.
  wait: (isDown?: boolean) => void;
}

const waiting = (): Waiting => {
  const isBusy = watched(false);
  let isDown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rest = (): void => {
    clearTimeout(timer);
    isDown = false;
    if (isBusy.now()) isBusy.set(false);
  };
  return {
    isBusy,
    rest,
    isDown: () => isDown,
    wait: (next = isDown) => {
      isDown = next;
      clearTimeout(timer);
      timer = setTimeout(rest, isDown ? longest : quiet);
      if (!isBusy.now()) isBusy.set(true);
    },
  };
};

// Whether the operator presses, scrolls or types in the list. It always ends by itself: `quiet` after the
// last of these, and while a finger stays down without a move, after `longest`.
export const listBusy = (): ListBusy => {
  const { isBusy, rest, isDown, wait } = waiting();
  const sign = (event: Event): void => {
    if (isInList(event)) wait();
  };
  const lifted = ({ touches }: Event & { touches?: TouchList }): void => {
    if (isDown() && touches?.length === 0) wait(false);
  };
  const down = (event: Event): void => {
    if (!isInList(event)) return;
    // If what the finger is on goes from the page, only that itself hears when it is lifted.
    for (const name of lifts) event.target?.addEventListener(name, lifted);
    wait(true);
  };
  const moved = ({ buttons }: PointerEvent): void => {
    // Without a button it was let go outside the page, where nobody hears of it.
    if (isDown()) wait(buttons !== 0);
  };
  const up = ({ type, pointerType }: PointerEvent): void => {
    // After a touch is cancelled the browser scrolls with the finger, which is still down.
    const isScroll = type === 'pointercancel' && pointerType === 'touch';
    if (isDown() && !isScroll) wait(false);
  };
  return {
    isBusy,
    rest,
    follow: (page) => {
      const until = new AbortController();
      const early = { signal: until.signal, capture: true, passive: true };
      page.addEventListener('pointerdown', down, early);
      page.addEventListener('pointermove', moved, early);
      page.addEventListener('pointerup', up, early);
      page.addEventListener('pointercancel', up, early);
      for (const name of lifts) page.addEventListener(name, lifted, early);
      for (const name of signs) page.addEventListener(name, sign, early);
      return () => {
        until.abort();
        rest();
      };
    },
  };
};
