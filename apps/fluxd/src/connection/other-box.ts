import type { Frame, KeyPair } from '@flux/protocol';

import type { BoxesAwake } from './boxes-awake.ts';
import type { Answering, MemberLine, Serve } from './member-line.ts';
import type { WhyOver } from './relay-socket.ts';
import { RelaySocket } from './relay-socket.ts';
import type { Room, RoomEvents } from './room.ts';

export interface OtherBoxOptions {
  // This box, and the other.
  self: string;
  box: { id: string; key: string };
  own: KeyPair;
  // Where it is called. Only the first is used.
  relays: () => readonly string[];
  // This box itself is not in its room at that relay yet.
  isDue: (relay: string) => boolean;
  // We are in its room.
  visit: (room: Room, box: { id: string; key: string }) => RoomEvents;
  // Answers what comes on its lines.
  serve: Serve;
  others: BoxesAwake;
  now: () => number;
}

interface Kept {
  line: MemberLine;
  // Seconds since it is up.
  age: number;
}

const firstPause = 2000;
const longestPause = 30_000;
// So calls of many boxes at one address do not all come at one moment.
const spreadMs = 1500;
// Not at once: the other may wait in our room already, and is through by then.
const soonestMs = 500;
// What ends a line sooner than this does not end it for good if we call at once.
const goodSeconds = 60;
// One that is neither heard nor said to be away counts as awake for so long, as all else here.
const silentSeconds = 75;

const random = (): number => {
  const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
  return value / 2 ** 32;
};

// The line to one other full box (2-messages-versions, 3.1). Both call, as one of an older version
// never does. The one with the lower id a little sooner, so that the other seldom has to.
export class OtherBox {
  readonly #options: OtherBoxOptions;
  // One that we opened, one that it opened, or for a short time both.
  readonly #lines = new Map<MemberLine['by'], Kept>();
  // While it is away we stay in its room, and hear from the relay when it is there again.
  #call: RelaySocket | undefined;
  #again: NodeJS.Timeout | undefined;
  #fails = 0;
  #unheard = 0;
  // It has said that this box was removed.
  #hasRemovedUs = false;
  #isClosed = false;

  constructor(options: OtherBoxOptions) {
    this.#options = options;
    this.#look();
  }

  // This box is at the relay again, so what failed before says nothing. Nor does a call that is not through:
  // it may wait at a relay that both have left.
  online(): void {
    this.#fails = 0;
    if (!this.#lines.has('us')) this.#hangUp();
    clearTimeout(this.#again);
    this.#again = undefined;
    this.#look();
  }

  // It says so itself, on a line that it has proved its key on. That is for good, so calling it again would only
  // bring the same.
  saidRemoved(): void {
    this.#hasRemovedUs = true;
    clearTimeout(this.#again);
    this.#again = undefined;
  }

  // This computer has slept: no line can be trusted.
  woke(): void {
    this.#endAll();
    this.online();
  }

  readonly serve: Serve = (line) => {
    const { serve } = this.#options;
    const before = this.#lines.get(line.by);
    const kept = { line, age: 0 };
    this.#lines.set(line.by, kept);
    // So it does not know of that any more.
    this.#hasRemovedUs = false;
    // It called again, so it has given up that one.
    before?.line.close();
    // Ours is not up yet and would not stay. The other side does not end its own, or both could go.
    if (line.by === 'them' && !this.#isOursToStay() && !this.#lines.has('us')) this.#hangUp();
    const answering = serve(line);
    return {
      frame: (frame) => {
        if (frame.type === 'hello') this.#hello(frame);
        answering.frame(frame);
      },
      gone: () => {
        this.#gone(kept, answering);
      },
    };
  };

  // Every second.
  tick(): void {
    const { others, box, now } = this.#options;
    const lines = [...this.#lines.values()];
    for (const kept of lines) {
      kept.age += 1;
      if (kept.age >= goodSeconds) this.#fails = 0;
    }
    const known = others.of(box.id);
    if (known?.awake !== true) return;
    // Not the time at which a line ends: this computer may have slept meanwhile.
    if (lines.some(({ line }) => line.silent() <= 1)) others.say(box.id, { ...known, last: now() });
    if (lines.length === 0) {
      this.#unheard += 1;
      if (this.#unheard >= silentSeconds) this.#away();
    }
    this.#keepOne();
  }

  close(): void {
    this.release();
    this.#endAll();
  }

  // It is not served any more, so it is not called either. Its lines end at the front door, which tells it why.
  release(): void {
    this.#isClosed = true;
    clearTimeout(this.#again);
    if (!this.#lines.has('us')) this.#hangUp();
  }

  #isOursToStay(): boolean {
    return this.#options.self < this.#options.box.id;
  }

  // Of two lines the one that the lower id opened stays. But only once it was heard after the other was
  // up: if the other box has slept, its new line is good and the old one is dead.
  #keepOne(): void {
    const [ours, theirs] = [this.#lines.get('us'), this.#lines.get('them')];
    if (ours === undefined || theirs === undefined) return;
    const [stays, goes] = this.#isOursToStay() ? [ours, theirs] : [theirs, ours];
    if (stays.line.silent() < Math.min(stays.age, goes.age)) goes.line.close();
  }

  #hello({ version, features }: Extract<Frame, { type: 'hello' }>): void {
    const { others, box, now } = this.#options;
    others.say(box.id, { awake: true, last: now(), version, features });
  }

  #gone(kept: Kept, answering: Answering): void {
    const { by } = kept.line;
    if (this.#lines.get(by) === kept) this.#lines.delete(by);
    this.#unheard = 0;
    this.#look();
    answering.gone();
  }

  #away(): void {
    const { others, box } = this.#options;
    const known = others.of(box.id);
    if (this.#lines.size === 0 && known) others.say(box.id, { ...known, awake: false });
  }

  // Calls it some time soon, unless there is a line or a call.
  #look(): void {
    const isCalled = this.#call !== undefined || this.#again !== undefined;
    const isOut = this.#isClosed || this.#hasRemovedUs;
    if (isOut || isCalled || this.#lines.size > 0) return;
    const pause =
      this.#fails === 0
        ? soonestMs + (spreadMs - soonestMs) * random()
        : Math.min(firstPause * 2 ** (this.#fails - 1), longestPause) * (0.5 + random() / 2);
    this.#again = setTimeout(
      () => {
        this.#again = undefined;
        if (this.#lines.size === 0) this.#dial();
      },
      pause + (this.#isOursToStay() ? 0 : spreadMs),
    );
  }

  #dial(): void {
    const { relays, isDue, box, own, visit } = this.#options;
    const [relay] = relays();
    // Once there is one, this box comes to it, and `online` is called.
    if (relay === undefined) return;
    // All boxes come back to a relay at about one time. Who calls before that waits in an empty room, and the
    // other calls as well: too many for the relay's limits, if they are at one address.
    if (isDue(relay)) {
      this.#away();
      this.#look();
      return;
    }
    const call = new RelaySocket({
      relay: new URL(relay),
      box: box.id,
      own,
      isGuest: true,
      hosting: (room) => {
        const events = visit(room, box);
        return {
          ...events,
          left: (number) => {
            events.left(number);
            this.#away();
            this.#moved(relay);
          },
        };
      },
      over: (why) => {
        this.#over(why);
      },
    });
    this.#call = call;
  }

  // Nobody waits where neither is to be reached any more. One of an older version would not call us.
  #moved(from: string): void {
    if (this.#options.relays()[0] === from) return;
    this.#hangUp();
    this.#look();
  }

  #over(why: WhyOver): void {
    this.#call = undefined;
    // One that the relay refuses, or that breaks, says nothing of that box.
    if (why === 'unreachable') this.#away();
    this.#fails += 1;
    this.#look();
  }

  #hangUp(): void {
    const call = this.#call;
    this.#call = undefined;
    call?.close();
  }

  #endAll(): void {
    this.#hangUp();
    for (const { line } of this.#lines.values()) line.close();
  }
}
