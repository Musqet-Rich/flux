import type { Frame } from '@flux/protocol';

import type { Line } from '../connection/seam.ts';
import { BoxLine } from './box-line.ts';
import { givesWork } from './gives-work.ts';
import { lineNumbers } from './line-numbers.ts';
import type { Box } from './member-list.ts';
import type { DialParts } from './other-boxes.ts';
import { OtherBoxes } from './other-boxes.ts';
import type { RelayLineOptions } from './relay-line-options.ts';
import type { Trouble } from './trouble.ts';
import type { WhyOver } from './why-over.ts';

const { mostLate, mostUntilUp, mostUntilUpAtAll, mostWait } = lineNumbers;

// One line of the app: to the first box that can be reached. Once that is up, it stays with it.
export class RelayLine implements Line {
  readonly #options: RelayLineOptions;
  readonly #tried = new Set<string>();
  // Not sent yet: all of them before there is a box, then those that give work.
  #held: Frame[] = [];
  #line: BoxLine | undefined;
  #box: string | undefined;
  // The box that is called to be the one of this line, from the call on.
  #tries: string | undefined;
  // So many have not finished their list in time.
  #late = 0;
  #isUp = false;
  // The box that is tried or in reach has brought its list, or a part of it.
  #hasSpoken = false;
  readonly #others: OtherBoxes;
  #isSure = false;
  // While the others are asked before there is a box: the one that will be tried then.
  #later: string | undefined;
  // This line has said what is wrong.
  #hasTrouble = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isOver = false;

  constructor(options: RelayLineOptions) {
    this.#options = options;
    this.#others = new OtherBoxes({
      home: options.home,
      dial: (box, parts) => this.#dial(box, parts),
      notThis: () => this.#tries ?? this.#later,
      isSure: () => this.#isSure,
      answered: () => {
        this.#answered();
      },
    });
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
    this.#others.close();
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
      this.#endUnheard();
      return;
    }
    this.#tried.add(box.id);
    this.#tries = box.id;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#tooLate(box.id);
    }, this.#options.caution.untilUp);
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

  // One that takes the call and never finishes its list would hold the line for good. So would one
  // that brings a new machine in each part of its list, and each of those the next.
  #tooLate(box: string): void {
    const { home, caution } = this.#options;
    this.#line?.close();
    this.#late += 1;
    caution.asksFirst = true;
    home.wasLate(box);
    if (this.#late < mostLate) this.#next();
    else this.#endUnheard();
  }

  // No box got as far as its whole list. If the time was too short for one, there is more next time.
  #endUnheard(): void {
    const { caution } = this.#options;
    if (this.#late > 0) caution.untilUp = Math.min(caution.untilUp * 2, mostUntilUpAtAll);
    this.#end();
  }

  #dial(box: Box, parts: DialParts): BoxLine {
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
      if (this.#line !== undefined) this.#others.add(box, this.#line);
      this.#next();
      return;
    }
    const { home, trouble } = this.#options;
    this.#box = box;
    this.#isUp = true;
    home.used(box);
    trouble({ state: 'none' });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#answered();
    }, mostWait);
    this.#others.ask();
    this.#flush();
  }

  #over(box: string, end: WhyOver): void {
    const { home, caution } = this.#options;
    // Before the others had answered. A box that has said nothing at all did not hide them, unless
    // some are named as removed: then they may know more than it.
    const mayHide = this.#hasSpoken || home.inDispute().length > 0;
    if (!this.#isSure && mayHide && end.why !== 'unreachable') caution.asksFirst = true;
    // And they have their turn before it, however long they take.
    if (this.#isUp && !this.#isSure) home.wasLate(box);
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
    this.#others.ask();
  }

  // All that were asked have answered, or five seconds are over.
  #answered(): void {
    // Between the two, the box that is called now has still to say what it knows.
    if (this.#isSure || (!this.#isUp && this.#later === undefined)) return;
    if (this.#others.isRefused) {
      this.#options.caution.asksFirst = true;
      this.#end();
      return;
    }
    this.#options.caution.asksFirst = false;
    if (this.#later === undefined) this.#sure();
    else {
      this.#later = undefined;
      // Those that are silent had their time.
      this.#others.stopWaiting();
      clearTimeout(this.#timer);
      this.#next();
    }
  }

  // Those that have not answered after five seconds are still listened to: they may
  // say that the box in reach was removed.
  #sure(): void {
    if (this.#isOver || this.#isSure) return;
    this.#isSure = true;
    this.#options.caution.untilUp = mostUntilUp;
    this.#flush();
  }

  // In the order they were given to us. Those that still have to wait are held again.
  #flush(): void {
    const held = this.#held;
    this.#held = [];
    for (const frame of held) this.send(frame);
  }
}
