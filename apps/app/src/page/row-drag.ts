import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { DropMark } from './drop-mark.ts';
import { dropMark } from './drop-mark.ts';
import { placeOfMark } from './place-of-mark.ts';

// For a finger, which else scrolls the list.
const longEnough = 500;
// In pixels: a finger is never quite still, and a click with a mouse nearly is.
const [still, clicked] = [12, 5];
// So near to an edge the list scrolls, by so much with each picture.
const [edge, step] = [44, 9];

interface Press {
  session: string;
  pointer: number;
  isFinger: boolean;
  x: number;
  y: number;
}

interface Options {
  // Those among which it can be moved, in their order, or none.
  rowsOf: (session: string) => readonly string[];
  // `to` is counted without the row itself.
  drop: (session: string, to: number) => void;
  // It was let go, and is no longer among those it was dragged between.
  lost: () => void;
}

// Drags a row of a list to another place in it: with a mouse at once, with a finger after a long
// press. It goes by which rows it is between and never by their numbers, as others can come and go
// meanwhile. Each row has its session in `data-session`, and what it is dragged by is `.main`.
export class RowDrag {
  readonly #options: Options;
  readonly #mark = watched<DropMark | null>(null);
  // Where it would go if it was let go now.
  readonly mark: Watched<DropMark | null> = this.#mark;
  #list: HTMLElement | undefined;
  #press: Press | undefined;
  // Those it was dragged between when that was last looked at.
  #others: ReadonlySet<string> = new Set();
  #timer: ReturnType<typeof setTimeout> | undefined;
  // The click and the swipe that a browser makes of it are not meant.
  #wasDrag = false;

  constructor(options: Options) {
    this.#options = options;
  }

  // Listens until the answer is called.
  attach(list: HTMLElement): () => void {
    this.#list = list;
    const until = new AbortController();
    const { signal } = until;
    const early = { signal, capture: true };
    list.addEventListener('pointerdown', this.#down, { signal });
    // A browser only lets go of scrolling if it is told so by one that is not passive.
    list.addEventListener('touchmove', this.#hold, { signal, passive: false });
    list.addEventListener('contextmenu', this.#hold, { signal });
    list.addEventListener('scroll', this.#aim, { signal });
    list.addEventListener('click', this.#swallow, early);
    list.addEventListener('touchend', this.#swallow, early);
    addEventListener('pointermove', this.#move, { signal });
    addEventListener('pointerup', this.#up, { signal });
    addEventListener('pointercancel', this.#cancel, { signal });
    addEventListener('blur', this.#cancel, { signal });
    addEventListener('keydown', this.#key, early);
    return () => {
      until.abort();
      this.#cancel();
      this.#list = undefined;
    };
  }

  // The rows are others now. The mark stays between those it was between, if they are still there.
  changed(): void {
    const mark = this.#mark.now();
    if (mark === null) return;
    const rows = this.#options.rowsOf(mark.session);
    // It stands among others now, as when it went from one part of the list to another.
    if (!rows.some((session) => this.#others.has(session))) {
      this.#cancel();
      this.#options.lost();
    } else if (placeOfMark(mark, rows) === undefined) this.#aim();
    else this.#keepOthers(mark.session, rows);
  }

  readonly #down = ({
    target,
    button,
    isPrimary,
    pointerId,
    pointerType,
    clientX,
    clientY,
  }: PointerEvent): void => {
    if (!isPrimary) return;
    this.#cancel();
    this.#wasDrag = false;
    const main = target instanceof Element ? target.closest('.main') : null;
    const session = main?.closest<HTMLElement>('[data-session]')?.dataset['session'];
    if (button !== 0 || session === undefined) return;
    if (this.#options.rowsOf(session).length < 2) return;
    const isFinger = pointerType === 'touch';
    this.#press = { session, pointer: pointerId, isFinger, x: clientX, y: clientY };
    if (isFinger) this.#timer = setTimeout(this.#start, longEnough);
  };

  readonly #start = (): void => {
    this.#wasDrag = true;
    this.#aim(undefined, true);
    this.#scroll();
  };

  readonly #move = ({ pointerId, clientX, clientY, buttons }: PointerEvent): void => {
    const press = this.#press;
    if (press?.pointer !== pointerId) return;
    if (this.#mark.now() !== null) {
      this.#press = { ...press, x: clientX, y: clientY };
      // It was let go outside the page, where nobody hears of it.
      if (buttons === 0) this.#cancel();
      else this.#aim();
      return;
    }
    const far = Math.hypot(clientX - press.x, clientY - press.y);
    if (press.isFinger && far > still) this.#cancel();
    if (press.isFinger || far <= clicked) return;
    this.#press = { ...press, x: clientX, y: clientY };
    this.#start();
  };

  readonly #up = ({ pointerId }: PointerEvent): void => {
    if (this.#press?.pointer !== pointerId) return;
    const mark = this.#mark.now();
    this.#cancel();
    if (mark === null) return;
    const to = placeOfMark(mark, this.#options.rowsOf(mark.session));
    if (to === undefined) this.#options.lost();
    else this.#options.drop(mark.session, to);
  };

  readonly #cancel = (): void => {
    clearTimeout(this.#timer);
    this.#press = undefined;
    if (this.#mark.now() !== null) this.#mark.set(null);
  };

  readonly #key = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || this.#mark.now() === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.#cancel();
  };

  // A long press opens a menu of the browser, and a finger that moves scrolls.
  readonly #hold = (event: Event): void => {
    const isPressed = event.type === 'contextmenu' && this.#press?.isFinger === true;
    if (event.cancelable && (isPressed || this.#mark.now() !== null)) event.preventDefault();
  };

  readonly #swallow = (event: UIEvent): void => {
    // A click from the keyboard has no `detail`.
    if (!this.#wasDrag || (event.type === 'click' && event.detail === 0)) return;
    event.stopPropagation();
    if (event.type === 'click') event.preventDefault();
  };

  // Marks where the finger is now.
  readonly #aim = (_event?: Event, isStart = false): void => {
    const press = this.#press;
    const before = this.#mark.now();
    if (press === undefined || (before === null && !isStart)) return;
    const all = this.#list?.querySelectorAll<HTMLElement>('[data-session]') ?? [];
    const items = new Map([...all].map((item) => [item.dataset['session'], item]));
    const among = this.#options.rowsOf(press.session);
    this.#keepOthers(press.session, among);
    const rows = among.flatMap((session) => {
      const at = items.get(session)?.getBoundingClientRect();
      return at === undefined ? [] : [{ session, middle: at.top + at.height / 2 }];
    });
    const mark = dropMark(press.session, rows, press.y);
    if (mark?.beside !== before?.beside || mark?.side !== before?.side)
      this.#mark.set(mark ?? null);
  };

  #keepOthers(own: string, rows: readonly string[]): void {
    this.#others = new Set(rows.filter((session) => session !== own));
  }

  readonly #scroll = (): void => {
    const press = this.#press;
    const list = this.#list;
    if (press === undefined || list === undefined || this.#mark.now() === null) return;
    const { top, bottom } = list.getBoundingClientRect();
    if (press.y < top + edge) list.scrollTop -= step;
    if (press.y > bottom - edge) list.scrollTop += step;
    requestAnimationFrame(this.#scroll);
  };
}
