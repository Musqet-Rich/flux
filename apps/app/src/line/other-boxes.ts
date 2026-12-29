import type { Frame } from '@flux/protocol';

import type { BoxLine } from './box-line.ts';
import type { Home } from './home.ts';
import { lineNumbers } from './line-numbers.ts';
import type { Box } from './member-list.ts';
import type { WhyOver } from './why-over.ts';

const { mostAtOnce, mostInDispute } = lineNumbers;

export interface DialParts {
  heard: (times: Readonly<Record<string, number>>) => void;
  frame: (frame: Frame) => void;
  up: () => void;
  over: (why: WhyOver) => void;
}

export interface OtherBoxesOptions {
  home: Home;
  dial: (box: Box, parts: DialParts) => BoxLine;
  // The box that this line is to, or will be.
  notThis: () => string | undefined;
  // Work goes already.
  isSure: () => boolean;
  // Nobody is waited for.
  answered: () => void;
}

// Beside the box of a line, others are asked for their lists of members: before work is given, one
// more full box has to say who is a member, if there is one that can. So do all that are named as
// removed: the box in reach may have been removed itself, and name those that know. They are asked
// side by side, or one that is silent would hide the others.
export class OtherBoxes {
  readonly #options: OtherBoxesOptions;
  readonly #lines = new Map<string, BoxLine>();
  // The boxes in dispute that were asked on this line.
  readonly #disputed = new Set<string>();
  // Those that have not answered yet, and those of them whose call goes on.
  readonly #waitedFor = new Set<string>();
  readonly #calling = new Set<string>();
  readonly #up = new Set<string>();
  // The second box, while it is asked and once it has answered.
  #second: string | undefined;
  // A call did not get as far as the relay's answer. So nobody knows whether that box is awake, and
  // no work is given on this line.
  #isRefused = false;

  constructor(options: OtherBoxesOptions) {
    this.#options = options;
  }

  get isRefused(): boolean {
    return this.#isRefused;
  }

  // Those whose whole list has come on this line.
  get answered(): ReadonlySet<string> {
    return this.#up;
  }

  // One that has brought what it knows, and is not asked again.
  add(box: string, line: BoxLine): void {
    this.#lines.set(box, line);
  }

  // Those that are silent had their time. They are still listened to.
  stopWaiting(): void {
    this.#waitedFor.clear();
  }

  close(): void {
    for (const line of this.#lines.values()) line.close();
  }

  // When one has answered this comes again, as what it brought may name others.
  ask(): void {
    const { home, notThis, isSure, answered } = this.#options;
    // Work goes after five seconds, and then nobody new is asked. Nor once the relay lets nobody in.
    if (!isSure() && !this.#isRefused) for (const box of home.inDispute()) this.#askInDispute(box);
    // The word of one that is named itself is none.
    const [second, one] = [this.#second, notThis()];
    if (second === undefined || second === one || !home.boxes().some(({ id }) => id === second)) {
      const box = home.boxes().find(({ id }) => id !== one && !this.#lines.has(id));
      this.#second = box?.id;
      if (box !== undefined && !this.#isRefused) this.#call(box);
    }
    if (this.#waitedFor.size === 0) answered();
  }

  #askInDispute(box: Box): void {
    if (this.#lines.has(box.id) || this.#disputed.size >= mostInDispute) return;
    const open = [...this.#disputed].filter((id) => this.#calling.has(id));
    if (open.length >= mostAtOnce) return;
    this.#disputed.add(box.id);
    this.#call(box);
  }

  #call(box: Box): void {
    const over = (isAnswer: boolean): void => {
      this.#calling.delete(box.id);
      if (isAnswer) this.#waitedFor.delete(box.id);
      this.ask();
    };
    this.#waitedFor.add(box.id);
    this.#calling.add(box.id);
    const line = this.#options.dial(box, {
      // Only the box in reach says when: another has a clock of its own.
      heard: () => {},
      frame: () => {},
      up: () => {
        this.#up.add(box.id);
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
    this.#lines.set(box.id, line);
  }
}
