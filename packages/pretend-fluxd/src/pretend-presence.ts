import type { BoxPresence } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { network } from './network.ts';
import { PretendError } from './pretend-error.ts';

// Which of the made-up boxes are awake.
export class PretendPresence {
  readonly #clock: Clock;
  readonly #boxes: Map<string, BoxPresence>;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#boxes = new Map(network.boxes(clock.now()).map((one) => [one.box, one]));
  }

  // One that is awake was last heard from just now.
  all(): BoxPresence[] {
    const now = this.#clock.now();
    return [...this.#boxes.values()].map(({ box, awake, last }) =>
      awake || last === undefined ? { box, awake, last: now } : { box, awake, last },
    );
  }

  has(box: string): boolean {
    return this.#boxes.has(box);
  }

  isAwake(box: string): boolean {
    return this.#boxes.get(box)?.awake === true;
  }

  // Gives back how it stands now, or nothing if it stood so already.
  set(box: string, awake: boolean): BoxPresence | undefined {
    const before = this.#boxes.get(box);
    if (before === undefined) throw new PretendError(`there is no box ${box}`);
    if (box === network.harbour) throw new PretendError('the box an app is connected to is awake');
    if (before.awake === awake) return undefined;
    const now = { box, awake, last: this.#clock.now() };
    this.#boxes.set(box, now);
    return now;
  }
}
