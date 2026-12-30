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

const { mostTurns, mostUntilUp, mostUntilUpAtAll, mostWait } = lineNumbers;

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
  // So many have had their turn on this line: they took the call, and it ended before their list was
  // whole.
  #turns = 0;
  // One of them would have needed more time.
  #isTooShort = false;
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
  // The relay let at least one call of this line through.
  #gotThrough = false;
  // The records that the box of this line was given.
  readonly #told = new Set<string>();
  // The question that shows, once it is answered, that the box has these removals.
  #proof: { id: string; members: readonly string[] } | undefined;
  readonly #stopHearing: () => void;

  constructor(options: RelayLineOptions) {
    this.#options = options;
    this.#stopHearing = options.home.onAnswer(() => {
      this.#answer();
    });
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
    if (this.#isUp && (this.#mayWork() || !givesWork(frame))) this.#line?.send(frame);
    else this.#held.push(frame);
  };

  readonly close = (): void => {
    this.#isOver = true;
    clearTimeout(this.#timer);
    this.#line?.close();
    this.#others.close();
    this.#stopHearing();
  };

  readonly check = (hasNewNetwork: boolean): void => {
    this.#line?.returned(hasNewNetwork);
    // Those that are asked first are called again from there.
    if (hasNewNetwork && this.#later !== undefined) this.#end();
  };

  #end(): void {
    if (this.#isOver) return;
    this.close();
    const { home, caution } = this.#options;
    // The others may need longer than it gave them, so they have their turn before it.
    if (this.#box !== undefined && !this.#isSure) home.hadTurn(this.#box);
    // A very long list on a slow line has to come through.
    if (this.#isTooShort && !this.#isSure) {
      caution.untilUp = Math.min(caution.untilUp * 2, mostUntilUpAtAll);
    }
    // What an earlier line said is no news any more.
    if (!this.#hasTrouble) this.#options.trouble({ state: 'none' });
    this.#options.events.closed();
  }

  #say(trouble: Trouble): void {
    this.#hasTrouble = true;
    this.#options.trouble(trouble);
  }

  #sayNoBox(): void {
    const { home } = this.#options;
    if (home.boxes().length > 0) return;
    const by = home.saidRemoved();
    if (home.isRemoved()) this.#say({ state: 'removed' });
    else this.#say(by.length === 0 ? { state: 'no_box' } : { state: 'said_removed', by });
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
    this.#sayNoBox();
    const box = this.#choose();
    if (box === undefined) {
      this.#end();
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
      frame: (frame) => {
        if (!this.#isProof(frame)) events.frame(frame);
      },
      up: () => {
        this.#up(box.id);
      },
      over: (why) => {
        this.#over(box.id, why);
      },
    });
  }

  // One that takes the call and never finishes its list would hold the line for good.
  #tooLate(box: string): void {
    const { home, caution } = this.#options;
    this.#line?.close();
    this.#isTooShort = true;
    caution.asksFirst = true;
    home.hadTurn(box);
    this.#hadTurn();
  }

  // However the call ended. A box could name one made-up machine after another, and each of those the
  // next, so a line does not go on for ever: the next one goes on where this one ended.
  #hadTurn(): void {
    this.#turns += 1;
    if (this.#turns < mostTurns) this.#next();
    else this.#end();
  }

  #dial(box: Box, parts: DialParts): BoxLine {
    const { home } = this.#options;
    const { pair: own, relay } = home.own;
    return new BoxLine({
      relay,
      own,
      box,
      // One that may have been removed learns nothing.
      records: () => {
        const texts = this.#isUsable(box.id) ? home.toPassOn() : [];
        if (box.id === this.#tries) for (const text of texts) this.#told.add(text);
        return texts;
      },
      brought: async (records, heard) => {
        await home.take(records, box.id);
        parts.heard(heard ?? {});
        this.#judge();
      },
      up: parts.up,
      frame: parts.frame,
      over: (end) => {
        // Also one that is only asked for its list, and one that is away: with many of them the relay
        // would let us call nobody else. The one this line is to may keep its place: see `#end`.
        if (end.why !== 'unreachable') this.#gotThrough = true;
        if (end.why !== 'unreachable' && box.id !== this.#box) home.hadTurn(box.id);
        parts.over(end);
      },
    });
  }

  // A box that somebody names as removed is not used, not even to the end of this line. And one that
  // would get no work now is left for another that has answered and would.
  #judge(): void {
    if (this.#box === undefined) return;
    const { home } = this.#options;
    const isBetter = ({ id }: Box): boolean => this.#others.answered.has(id) && home.mayWork(id);
    const isIdle = this.#isSure && !home.mayWork(this.#box);
    if (!this.#isUsable(this.#box) || (isIdle && home.boxes().some((one) => isBetter(one))))
      this.#end();
  }

  #mayWork(): boolean {
    return this.#isSure && this.#box !== undefined && this.#options.home.mayWork(this.#box);
  }

  // The operator has answered a question. The box hears of it at once, and work that was held may go.
  #answer(): void {
    this.#judge();
    if (this.#isOver || !this.#isUp) return;
    this.#tell();
    this.#flush();
    this.#prove();
  }

  #tell(): void {
    if (this.#box === undefined) return;
    const news = this.#options.home.words(this.#box).filter((text) => !this.#told.has(text));
    for (const text of news) this.#told.add(text);
    if (news.length > 0) this.#line?.tell(news);
  }

  // A box says nothing when it is told of a removal. But it deals with one message after the other, so
  // once it answers something that was asked later, it has it. What is asked is of no meaning to it.
  #prove(): void {
    // What was asked last may have ended it.
    if (this.#isOver) return;
    const removed = this.#options.home.removals.now().filter(({ isKnown }) => !isKnown);
    if (removed.length === 0) return;
    const id = crypto.randomUUID();
    this.#proof = { id, members: removed.map(({ member }) => member.id) };
    const params = { pairing: crypto.randomUUID() };
    this.#line?.send({ type: 'req', id, method: 'pairing.cancel', params });
  }

  #isProof(frame: Frame): boolean {
    if (frame.type !== 'res' || this.#proof === undefined || frame.id !== this.#proof.id)
      return false;
    this.#options.home.known(this.#proof.members);
    this.#proof = undefined;
    return true;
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
      this.#hadTurn();
      return;
    }
    this.#box = box;
    this.#isUp = true;
    this.#options.trouble({ state: 'none' });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#answered();
    }, mostWait);
    this.#tell();
    this.#others.ask();
    this.#flush();
    this.#prove();
  }

  #over(box: string, end: WhyOver): void {
    const { home, caution } = this.#options;
    // Before the others had answered. A box that has said nothing at all did not hide them, unless
    // some are named as removed: then they may know more than it.
    const mayHide = this.#hasSpoken || home.inDispute().length > 0;
    if (!this.#isSure && mayHide && end.why !== 'unreachable') caution.asksFirst = true;
    if (end.why === 'removed') home.removed(box);
    if (end.why === 'refused') this.#say({ state: 'refused', see: end.see });
    if (end.why === 'other_version') this.#say({ state: 'other_version' });
    // Without the relay no box is reached. And above, a line has one box from its start to its end.
    if (this.#isUp || end.why === 'unreachable') {
      this.#sayNoBox();
      this.#end();
    } else if (end.why === 'away') this.#next();
    else this.#hadTurn();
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
      // It was not called, but if it kept its place the same would be asked before it each time.
      if (this.#later !== undefined && this.#gotThrough) this.#options.home.hadTurn(this.#later);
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
    const { home, caution } = this.#options;
    if (this.#box !== undefined) {
      if (home.mayWork(this.#box)) home.used(this.#box);
      else home.hadTurn(this.#box);
    }
    caution.untilUp = mostUntilUp;
    this.#judge();
    if (!this.#isOver) this.#flush();
  }

  // In the order they were given to us. Those that still have to wait are held again.
  #flush(): void {
    const held = this.#held;
    this.#held = [];
    for (const frame of held) this.send(frame);
  }
}
