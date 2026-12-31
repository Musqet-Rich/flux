import type { FromRelay } from '@flux/protocol';
import { guestFrame, limits } from '@flux/protocol';

import type { Backlog, Waiter } from './backlog.ts';
import { frameCost } from './frame-cost.ts';
import type { Ending, Peer } from './peer.ts';

export interface RoomOptions {
  // How many guests, and how many of them from one address.
  guests: number;
  guestsPerAddress: number;
  // What may wait, as `frameCost` counts. A guest with more waiting for it is cut off.
  waitingForGuest: number;
  // A guest with more than the first waiting for the host is not read from until some has gone.
  // One that has more than the second all the same is cut off.
  waitingForHost: number;
  mostForHost: number;
  // The highest guest number. At least `guests`, or there may be none to give.
  lastGuest: number;
}

interface Host extends Waiter {
  peer: Peer;
}

export interface Guest extends Waiter {
  number: number;
  peer: Peer;
  // What it has sent and the host has not taken, and what waits for it. Of the first, what has
  // started counts in the `waiting` of the host, since only the host's end takes it back.
  forHost: number;
  forIt: number;
}

type Notice = Extract<
  FromRelay,
  { type: 'host_joined' | 'host_left' | 'no_host' | 'guest_joined' | 'guest_left' }
>;

const notice = (message: Notice): string => JSON.stringify(message);
const joined = JSON.stringify({ ok: true });

// One box's room: who is in it, and who gets what (2-messages-versions, 2.2). A guest's data goes
// to the host only, and the host's to the one guest it names.
export class RelayRoom {
  #host: Host | undefined;
  readonly #guests = new Map<number, Guest>();
  readonly #options: RoomOptions;
  readonly #backlog: Backlog;
  #nextGuest = 1;
  // The numbers that were taken when the count last started again.
  #passedOver: ReadonlySet<number> = new Set();

  constructor(options: RoomOptions, backlog: Backlog) {
    this.#options = options;
    this.#backlog = backlog;
  }

  isEmpty(): boolean {
    return this.#host === undefined && this.#guests.size === 0;
  }

  // Why one more guest from this address cannot join, if so.
  refusal(address: string): string | undefined {
    if (this.#guests.size >= this.#options.guests) return 'room_full';
    const same = [...this.#guests.values()].filter((guest) => guest.address === address);
    return same.length >= this.#options.guestsPerAddress ? 'too_many_from_address' : undefined;
  }

  // Whoever calls this has checked the proof, so it is the same box, and the connection it had
  // before is dead or about to be. What waits for that one is forgotten, so its guests can go on.
  addHost(address: string, peer: Peer): void {
    const old = this.#host;
    if (old !== undefined) {
      this.removeHost(old.peer);
      old.peer.end('replaced');
    }
    this.#host = {
      address,
      peer,
      waiting: 0,
      giveUp: () => {
        this.removeHost(peer);
        peer.cut();
      },
    };
    peer.send(joined);
    for (const guest of this.#guests.keys()) peer.send(notice({ type: 'guest_joined', guest }));
    this.#tellGuests('host_joined');
  }

  removeHost(peer: Peer): void {
    if (this.#host?.peer !== peer) return;
    this.#host = undefined;
    this.#tellGuests('host_left');
  }

  addGuest(address: string, peer: Peer): Guest {
    const number = this.#newNumber();
    const guest: Guest = {
      number,
      address,
      peer,
      waiting: 0,
      forHost: 0,
      forIt: 0,
      giveUp: () => {
        this.#giveUp(guest);
      },
    };
    this.#guests.set(number, guest);
    peer.send(joined);
    if (this.#host === undefined) peer.send(notice({ type: 'no_host' }));
    else this.#host.peer.send(notice({ type: 'guest_joined', guest: number }));
    return guest;
  }

  removeGuest(guest: Guest): void {
    // Its number may be somebody else's by now.
    if (this.#guests.get(guest.number) !== guest) return;
    this.#guests.delete(guest.number);
    this.#host?.peer.send(notice({ type: 'guest_left', guest: guest.number }));
  }

  // Only the host may, and only for a guest of its own room.
  drop(from: Peer, number: number): void {
    const guest = this.#host?.peer === from ? this.#guests.get(number) : undefined;
    if (guest === undefined) return;
    this.removeGuest(guest);
    guest.peer.end('dropped');
  }

  // One data message of the host. Gives the reason if its connection has to end for it.
  fromHost(from: Peer, data: Uint8Array<ArrayBuffer>): Ending | undefined {
    const frame = guestFrame.read(data);
    if (frame === undefined) return 'malformed';
    // None if it has just left, and the host does not know yet.
    const guest = this.#host?.peer === from ? this.#guests.get(frame.guest) : undefined;
    if (guest === undefined) return undefined;
    // A slow guest cannot be waited for: the host's other guests would wait with it.
    const cost = frameCost(frame.sealed.length);
    if (guest.forIt + cost > this.#options.waitingForGuest) {
      this.#giveUp(guest);
      return undefined;
    }
    guest.forIt += cost;
    this.#backlog.add(guest, cost);
    guest.peer.send(frame.sealed, {
      gone: () => {
        guest.forIt -= cost;
        this.#backlog.remove(guest, cost);
      },
    });
    this.#backlog.hold(guest, cost);
    return undefined;
  }

  // One data message of a guest. With no host it is lost; the guest has been told there is none.
  fromGuest(guest: Guest, sealed: Uint8Array<ArrayBuffer>): Ending | undefined {
    if (sealed.length === 0) return 'malformed';
    if (sealed.length > limits.frame) return 'too_large';
    const host = this.#host;
    if (host === undefined || this.#guests.get(guest.number) !== guest) return undefined;
    // The host is not cut off for being slow, or any guest could shut everybody out by sending a
    // lot. The guest that sends too fast waits instead, so each has little in memory.
    const { waitingForHost, mostForHost } = this.#options;
    const cost = frameCost(sealed.length);
    guest.forHost += cost;
    let holder: Waiter = guest;
    this.#backlog.add(holder, cost);
    if (guest.forHost > waitingForHost) guest.peer.pause();
    host.peer.send(guestFrame.write({ guest: guest.number, sealed }), {
      from: guest,
      started: () => {
        this.#backlog.remove(guest, cost);
        holder = host;
        this.#backlog.add(host, cost);
        this.#backlog.hold(host, cost);
      },
      gone: () => {
        guest.forHost -= cost;
        this.#backlog.remove(holder, cost);
        if (guest.forHost <= waitingForHost) guest.peer.resume();
      },
    });
    // What had been read before the pause still comes. That can be ten thousand tiny frames.
    if (guest.forHost > mostForHost) this.#giveUp(guest);
    else if (holder === guest) this.#backlog.hold(guest, cost);
    return undefined;
  }

  // One host never gets the same number for two guests: its `drop` or frame for the first, if late,
  // would reach the second. What a host says counts only while it is the host of this room, so the
  // count may start again once it is not. It can connect again at once.
  #newNumber(): number {
    for (;;) {
      if (this.#nextGuest > this.#options.lastGuest) {
        this.#host?.giveUp();
        this.#nextGuest = 1;
        // Also once those guests have left: the next host may have heard of them.
        this.#passedOver = new Set(this.#guests.keys());
      }
      const number = this.#nextGuest;
      this.#nextGuest += 1;
      if (!this.#passedOver.has(number)) return number;
    }
  }

  // The guest may have left already, with its data still waiting for the host.
  #giveUp(guest: Guest): void {
    this.#host?.peer.forget(guest);
    this.removeGuest(guest);
    guest.peer.cut();
  }

  #tellGuests(type: 'host_joined' | 'host_left'): void {
    for (const guest of this.#guests.values()) guest.peer.send(notice({ type }));
  }
}
