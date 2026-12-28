import type { Frame } from '@flux/protocol';

import type { Line, LineEvents } from '../connection/seam.ts';
import { BoxLine } from './box-line.ts';
import type { Home } from './home.ts';
import type { Box } from './member-list.ts';
import type { Trouble } from './trouble.ts';
import type { WhyOver } from './why-over.ts';

export interface RelayLineOptions {
  home: Home;
  events: LineEvents;
  avoid: readonly string[];
  trouble: (trouble: Trouble) => void;
}

// How long a second box is waited for (2-messages-versions, 3.1).
const mostWait = 5000;

// What gives a box work or changes something. A box that was removed must not get it.
const givesWork = (frame: Frame): boolean =>
  frame.type === 'req' && (frame.method === 'command.send' || frame.method === 'value.set');

// One line of the app: to the first box that can be reached. Once that is up, it stays with it.
export class RelayLine implements Line {
  readonly #options: RelayLineOptions;
  readonly #tried = new Set<string>();
  // Not sent yet: all of them before there is a box, then those that give work.
  #held: Frame[] = [];
  #line: BoxLine | undefined;
  #box: string | undefined;
  #isUp = false;
  // To another box, only for its list of members.
  #second: BoxLine | undefined;
  readonly #asked = new Set<string>();
  #isSure = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isOver = false;

  constructor(options: RelayLineOptions) {
    this.#options = options;
    // Nothing is heard before `open` has returned.
    queueMicrotask(() => {
      this.#next();
    });
  }

  readonly box = (): string | undefined => this.#box;

  readonly send = (frame: Frame): void => {
    if (this.#isOver) return;
    if (this.#isUp && (this.#isSure || !givesWork(frame))) this.#line?.send(frame);
    else this.#held.push(frame);
  };

  readonly close = (): void => {
    this.#isOver = true;
    this.#held = [];
    clearTimeout(this.#timer);
    this.#line?.close();
    this.#second?.close();
  };

  readonly check = (hasNewNetwork: boolean): void => {
    this.#line?.returned(hasNewNetwork);
  };

  #end(): void {
    if (this.#isOver) return;
    this.close();
    this.#options.events.closed();
  }

  // The next box that was not tried on this line. Those to avoid come last.
  #next(): void {
    if (this.#isOver) return;
    const { home, avoid, trouble, events } = this.#options;
    const all = home.boxes();
    if (all.length === 0) trouble({ state: home.isRemoved() ? 'removed' : 'no_box' });
    const [box] = all
      .filter(({ id }) => !this.#tried.has(id))
      .toSorted((a, b) => Number(avoid.includes(a.id)) - Number(avoid.includes(b.id)));
    if (box === undefined) {
      this.#end();
      return;
    }
    this.#tried.add(box.id);
    let times: Readonly<Record<string, number>> = {};
    this.#line = this.#dial(box, {
      heard: (more) => {
        times = { ...times, ...more };
        home.heard(times);
      },
      frame: events.frame,
      up: () => {
        this.#up(box.id);
      },
      over: (why) => {
        this.#over(box.id, why);
      },
    });
  }

  #dial(
    box: Box,
    parts: {
      heard: (times: Readonly<Record<string, number>>) => void;
      frame: (frame: Frame) => void;
      up: () => void;
      over: (why: WhyOver) => void;
    },
  ): BoxLine {
    const { home } = this.#options;
    const { pair: own, relay } = home.own;
    return new BoxLine({
      relay,
      own,
      box,
      records: () => home.toPassOn(),
      brought: async (records, heard) => {
        await home.take(records, box.id);
        parts.heard(heard ?? {});
        this.#judge();
      },
      up: parts.up,
      frame: parts.frame,
      over: parts.over,
    });
  }

  // A box that somebody names as removed is not used, not even to the end of this line.
  #judge(): void {
    if (this.#box !== undefined && !this.#isUsable(this.#box)) this.#end();
  }

  #isUsable(box: string): boolean {
    return this.#options.home.boxes().some(({ id }) => id === box);
  }

  #up(box: string): void {
    // Its own list may say that it was removed.
    if (!this.#isUsable(box)) {
      this.#line?.close();
      this.#next();
      return;
    }
    const { home, trouble } = this.#options;
    this.#box = box;
    this.#isUp = true;
    home.used(box);
    trouble({ state: 'none' });
    this.#asked.add(box);
    this.#timer = setTimeout(() => {
      this.#sure();
    }, mostWait);
    this.#askSecond();
    this.#flush();
  }

  #over(box: string, end: WhyOver): void {
    const { home, trouble } = this.#options;
    if (end.why === 'removed') home.removed(box);
    if (end.why === 'refused') trouble({ state: 'refused', see: end.see });
    if (end.why === 'other_version') trouble({ state: 'other_version' });
    // Without the relay no box is reached. And above, a line has one box from its start to its end.
    if (this.#isUp || end.why === 'unreachable') {
      if (home.isRemoved()) trouble({ state: 'removed' });
      this.#end();
    } else this.#next();
  }

  // Before work is given, one more full box has to say who is a member, if there is one that can.
  #askSecond(): void {
    if (this.#isOver || this.#isSure) return;
    const box = this.#options.home.boxes().find(({ id }) => !this.#asked.has(id));
    if (box === undefined) {
      this.#sure();
      return;
    }
    this.#asked.add(box.id);
    this.#second = this.#dial(box, {
      // Only the box in reach says when: another has a clock of its own.
      heard: () => {},
      frame: () => {},
      up: () => {
        this.#sure();
      },
      over: ({ why }) => {
        if (why === 'removed') this.#options.home.removed(box.id);
        this.#askSecond();
      },
    });
  }

  #sure(): void {
    if (this.#isOver || this.#isSure) return;
    this.#isSure = true;
    clearTimeout(this.#timer);
    // It is to have our list as well.
    void this.#second?.leave();
    this.#flush();
  }

  // In the order they were given to us. Those that still have to wait are held again.
  #flush(): void {
    const held = this.#held;
    this.#held = [];
    for (const frame of held) this.send(frame);
  }
}
