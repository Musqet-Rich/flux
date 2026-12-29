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
  // One for all lines of the app, one after the other.
  caution: Caution;
}

export interface Caution {
  // The line before ended and the others had not all answered. A box that was removed can bring that
  // about each time, so the others are now asked before any box is given the line.
  asksFirst: boolean;
}

// How long a second box is waited for (2-messages-versions, 3.1).
const mostWait = 5000;
// Of the boxes in dispute: so many at one time, those known longest first, and so many on one line. A
// box that lies can name any number, and the relay lets one address in 30 times a minute. That is
// enough for one line, and not for several in a minute: see `#isRefused`.
const mostAtOnce = 8;
const mostInDispute = 24;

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
  // The box that is tried or in reach has brought its list, or a part of it.
  #hasSpoken = false;
  // To other boxes, only for their lists of members, by box.
  readonly #others = new Map<string, BoxLine>();
  // The boxes in dispute that were asked on this line.
  readonly #disputed = new Set<string>();
  // Those that have not answered yet, and those of them whose call goes on.
  readonly #waitedFor = new Set<string>();
  readonly #calling = new Set<string>();
  // The second box, while it is asked and once it has answered.
  #second: string | undefined;
  #isSure = false;
  // While the others are asked before there is a box: the one that will be tried then.
  #later: string | undefined;
  // A call to another box did not get as far as the relay's answer. So nobody knows whether that box is
  // awake, and no work is given on this line.
  #isRefused = false;
  // This line has said what is wrong.
  #hasTrouble = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isOver = false;

  constructor(options: RelayLineOptions) {
    this.#options = options;
    // Nothing is heard before `open` has returned.
    queueMicrotask(() => {
      if (options.caution.asksFirst) this.#askFirst();
      else this.#next();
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
    clearTimeout(this.#timer);
    this.#line?.close();
    for (const other of this.#others.values()) other.close();
  };

  readonly check = (hasNewNetwork: boolean): void => {
    this.#line?.returned(hasNewNetwork);
    // Those that are asked first are called again from there.
    if (hasNewNetwork && this.#later !== undefined) this.#end();
  };

  #end(): void {
    if (this.#isOver) return;
    this.close();
    // What an earlier line said is no news any more.
    if (!this.#hasTrouble) this.#options.trouble({ state: 'none' });
    this.#options.events.closed();
  }

  #say(trouble: Trouble): void {
    this.#hasTrouble = true;
    this.#options.trouble(trouble);
  }

  // The next box that was not tried on this line. Those to avoid come last.
  #choose(): Box | undefined {
    const { home, avoid } = this.#options;
    return home
      .boxes()
      .filter(({ id }) => !this.#tried.has(id))
      .toSorted((a, b) => Number(avoid.includes(a.id)) - Number(avoid.includes(b.id)))[0];
  }

  #next(): void {
    if (this.#isOver) return;
    const { home, events } = this.#options;
    if (home.boxes().length === 0) this.#say({ state: home.isRemoved() ? 'removed' : 'no_box' });
    const box = this.#choose();
    if (box === undefined) {
      this.#end();
      return;
    }
    this.#tried.add(box.id);
    this.#hasSpoken = false;
    let times: Readonly<Record<string, number>> = {};
    this.#line = this.#dial(box, {
      heard: (more) => {
        this.#hasSpoken = true;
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
      // One that may have been removed learns nothing.
      records: () => (this.#isUsable(box.id) ? home.toPassOn() : []),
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
      // It has brought what it knows, and is not asked again.
      if (this.#line !== undefined) this.#others.set(box, this.#line);
      this.#next();
      return;
    }
    const { home, trouble } = this.#options;
    this.#box = box;
    this.#isUp = true;
    home.used(box);
    trouble({ state: 'none' });
    this.#timer = setTimeout(() => {
      this.#answered();
    }, mostWait);
    this.#askOthers();
    this.#flush();
  }

  #over(box: string, end: WhyOver): void {
    const { home, caution } = this.#options;
    // Before the others had answered. If it has said nothing at all it did not hide them.
    const mayHide = this.#hasSpoken || home.inDispute().length > 0;
    if (!this.#isSure && mayHide && end.why !== 'unreachable') caution.asksFirst = true;
    if (end.why === 'removed') home.removed(box);
    if (end.why === 'refused') this.#say({ state: 'refused', see: end.see });
    if (end.why === 'other_version') this.#say({ state: 'other_version' });
    // Without the relay no box is reached. And above, a line has one box from its start to its end.
    if (this.#isUp || end.why === 'unreachable') {
      if (home.isRemoved()) this.#say({ state: 'removed' });
      this.#end();
    } else this.#next();
  }

  #askFirst(): void {
    this.#later = this.#choose()?.id;
    if (this.#later === undefined) {
      this.#next();
      return;
    }
    this.#timer = setTimeout(() => {
      this.#answered();
    }, mostWait);
    this.#askOthers();
  }

  // All that were asked have answered, or five seconds are over.
  #answered(): void {
    if (this.#isSure) return;
    if (this.#isRefused) {
      this.#options.caution.asksFirst = true;
      this.#end();
      return;
    }
    this.#options.caution.asksFirst = false;
    if (this.#later === undefined) this.#sure();
    else {
      this.#later = undefined;
      // Those that are silent had their time.
      this.#waitedFor.clear();
      clearTimeout(this.#timer);
      this.#next();
    }
  }

  // Before work is given, one more full box has to say who is a member, if there is one that can. So
  // do all that are named as removed: the box in reach may have been removed itself, and name those
  // that know. They are asked side by side, or one that is silent would hide the others.
  #askOthers(): void {
    const { home } = this.#options;
    // Work goes after five seconds, and then nobody new is asked. Nor once the relay lets nobody in.
    if (!this.#isSure && !this.#isRefused)
      for (const box of home.inDispute()) this.#askInDispute(box);
    // The word of one that is named itself is none.
    const [second, inReach] = [this.#second, this.#box ?? this.#later];
    if (second === undefined || second === inReach || !this.#isUsable(second)) {
      const box = home.boxes().find(({ id }) => id !== inReach && !this.#others.has(id));
      this.#second = box?.id;
      if (box !== undefined && !this.#isRefused) this.#ask(box);
    }
    if (this.#waitedFor.size === 0) this.#answered();
  }

  // When one has answered this comes again, for the next.
  #askInDispute(box: Box): void {
    if (this.#others.has(box.id) || this.#disputed.size >= mostInDispute) return;
    const open = [...this.#disputed].filter((id) => this.#calling.has(id));
    if (open.length >= mostAtOnce) return;
    this.#disputed.add(box.id);
    this.#ask(box);
  }

  #ask(box: Box): void {
    const over = (isAnswer: boolean): void => {
      this.#calling.delete(box.id);
      if (isAnswer) this.#waitedFor.delete(box.id);
      // What it brought may name others.
      this.#askOthers();
    };
    this.#waitedFor.add(box.id);
    this.#calling.add(box.id);
    const line = this.#dial(box, {
      // Only the box in reach says when: another has a clock of its own.
      heard: () => {},
      frame: () => {},
      up: () => {
        // It is to have our list as well.
        void line.leave();
        over(true);
      },
      over: ({ why }) => {
        if (why === 'removed') this.#options.home.removed(box.id);
        if (this.#second === box.id) this.#second = undefined;
        if (why === 'unreachable') this.#isRefused = true;
        // Whoever fills its room, or changes what it says, could bring about a `lost`.
        over(why !== 'lost');
      },
    });
    this.#others.set(box.id, line);
  }

  // Those that have not answered after five seconds are still listened to: they may
  // say that the box in reach was removed.
  #sure(): void {
    if (this.#isOver || this.#isSure) return;
    this.#isSure = true;
    this.#flush();
  }

  // In the order they were given to us. Those that still have to wait are held again.
  #flush(): void {
    const held = this.#held;
    this.#held = [];
    for (const frame of held) this.send(frame);
  }
}
