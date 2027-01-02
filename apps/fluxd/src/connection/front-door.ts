import type { KeyPair } from '@flux/protocol';
import { handshake } from '@flux/protocol';

import type { News } from '../members/member-news.ts';
import type { Members } from '../members/members.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { greetCalled } from './greet-called.ts';
import { greetCaller } from './greet-caller.ts';
import type { GuestLineOptions } from './guest-line.ts';
import { GuestLine } from './guest-line.ts';
import type { Serve } from './member-line.ts';
import type { Room, RoomEvents } from './room.ts';

export interface FrontDoorOptions {
  // This box.
  self: string;
  own: KeyPair;
  members: Members;
  serve: Serve;
  // Where somebody goes whom the list of members does not know.
  stranger: GuestLineOptions['stranger'];
  // A member says, with its own key, that this box was removed.
  saidRemoved: (by: string) => void;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// Twice what the relay lets into one room.
const mostGuests = 64;
// As many as the relay lets in from one address. So more are lines that have died.
const mostOfOneMember = 16;
// Each costs some arithmetic, and anybody who knows the key of a member can send its hello.
const mostAnswersASecond = 32;
// How often a box may come into its room while we are there. Each time costs as much, and only the relay
// says that it came. One that starts anew comes once.
const mostArrivalsASecond = 4;

// Everybody who calls at this box's room, and the boxes that this one calls. Only members that are
// served get past it, and they lose their lines when that ends (3-security, 2.4 and 3.3).
export class FrontDoor {
  readonly #options: FrontDoorOptions;
  readonly #guests = new Map<number, GuestLine>();
  // By their ids.
  readonly #called = new Map<string, GuestLine>();
  #answers = 0;
  #isUnstored = false;

  constructor(options: FrontDoorOptions) {
    this.#options = options;
    // Whoever is not served any more loses its lines at once.
    options.members.watch(() => {
      for (const line of this.#all()) line.judge();
    });
  }

  // The room is ours. One at a time: `over` of the last one comes first.
  host(room: Room): RoomEvents {
    const clock = setInterval(() => {
      this.#answers = 0;
      for (const guest of this.#guests.values()) guest.tick();
    }, 1000);
    return {
      joined: (number) => {
        this.#leave(number);
        if (this.#guests.size >= mostGuests) room.drop(number);
        else this.#guests.set(number, this.#guest(room, number));
      },
      left: (number) => {
        this.#leave(number);
      },
      data: async (number, sealed) => {
        await this.#guests.get(number)?.data(sealed);
      },
      over: () => {
        clearInterval(clock);
        for (const number of this.#guests.keys()) this.#leave(number);
      },
    };
  }

  // We are in the room of this box, which is there from `joined` to `left`.
  visit(room: Room, box: { id: string; key: string }): RoomEvents {
    const leave = (): void => {
      const line = this.#called.get(box.id);
      this.#called.delete(box.id);
      line?.gone();
    };
    let arrivals = 0;
    const clock = setInterval(() => {
      arrivals = 0;
      this.#called.get(box.id)?.tick();
    }, 1000);
    return {
      joined: (number) => {
        leave();
        arrivals += 1;
        if (arrivals > mostArrivalsASecond) room.drop(number);
        else void this.#call(room, number, box);
      },
      left: leave,
      data: async (_, sealed) => {
        await this.#called.get(box.id)?.data(sealed);
      },
      over: () => {
        clearInterval(clock);
        leave();
      },
    };
  }

  async #call(room: Room, number: number, { id, key }: { id: string; key: string }): Promise<void> {
    const calling = handshake.call(this.#options.own, key);
    const line = this.#line(room, number, {
      by: 'us',
      greet: async (data) => greetCalled(id, await calling, data),
      drop: () => {
        this.#called.delete(id);
        room.drop(number);
      },
      proved: () => {},
    });
    this.#called.set(id, line);
    const hello = await calling.then((call) => call.hello).catch(() => null);
    if (this.#called.get(id) !== line) return;
    if (hello) room.send(number, hello, () => {});
    // No key at all.
    else line.end();
  }

  #all(): GuestLine[] {
    return [...this.#guests.values(), ...this.#called.values()];
  }

  // Records that are new here, for all the others: also what the operator did at this box.
  pass(news: News, from?: string): void {
    for (const guest of this.#all()) {
      const { member } = guest;
      const records = member === undefined || member === from ? [] : news.for(member);
      if (member !== undefined && records.length > 0) {
        guest.tell({ ...this.#options.members.listFor(member), records });
      }
    }
  }

  #leave(number: number): void {
    const guest = this.#guests.get(number);
    this.#guests.delete(number);
    guest?.gone();
  }

  #guest(room: Room, number: number): GuestLine {
    const mayAnswer = (): boolean => {
      this.#answers += 1;
      return this.#answers <= mostAnswersASecond;
    };
    const guest: GuestLine = this.#line(room, number, {
      by: 'them',
      greet: (data) => greetCaller(data, { ...this.#options, mayAnswer }),
      drop: () => {
        this.#guests.delete(number);
        room.drop(number);
      },
      proved: (id) => {
        this.#makeRoom(id, guest);
      },
    });
    return guest;
  }

  #line(
    room: Room,
    number: number,
    its: Pick<GuestLineOptions, 'by' | 'greet' | 'drop' | 'proved'>,
  ): GuestLine {
    return new GuestLine({
      ...this.#options,
      ...its,
      send: (sealed, left) => {
        room.send(number, sealed, left);
      },
      brought: (from, records) => this.#take(from, records),
    });
  }

  // Of too many lines of one member, the one that was silent longest goes.
  #makeRoom(id: string, newest: GuestLine): void {
    const others = [...this.#guests.values()].filter(
      (guest) => guest.member === id && guest !== newest,
    );
    if (others.length < mostOfOneMember) return;
    others.toSorted((a, b) => b.silent - a.silent)[0]?.end();
  }

  async #take(from: string, texts: readonly string[]): Promise<void> {
    if (texts.length === 0) return;
    const { members, warn } = this.#options;
    try {
      this.pass(await members.take([{ from, texts }]), from);
      this.#isUnstored = false;
    } catch (error) {
      if (!(error instanceof NotStoredError)) throw error;
      const { removals } = error;
      // A removal is for everybody.
      this.pass({ isEmpty: removals.length === 0, for: () => [...removals] }, from);
      if (removals.length > 0)
        warn(`${error.message}. What was removed stays out until fluxd stops.`);
      // Every member may bring something, and it would be said each time.
      else if (!this.#isUnstored) warn(`${error.message}.`);
      this.#isUnstored = true;
    }
  }
}
