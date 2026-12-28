import type { FromRelay } from '@flux/protocol';
import { guestFrame, limits } from '@flux/protocol';

import type { Ending, Peer } from './peer.ts';

export interface RoomOptions {
  // How many guests, and how many of them from one address.
  guests: number;
  guestsPerAddress: number;
  // A guest with more bytes than this waiting for it is cut off.
  unsentToGuest: number;
  // A guest with more bytes than this waiting for the host is not read from until some have gone.
  unsentFromGuest: number;
}

export interface Guest {
  number: number;
  address: string;
  peer: Peer;
  // Bytes from it that wait for the host.
  waiting: number;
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
  #host: Peer | undefined;
  readonly #guests = new Map<number, Guest>();
  readonly #options: RoomOptions;

  constructor(options: RoomOptions) {
    this.#options = options;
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
  // before is dead or about to be.
  addHost(peer: Peer): void {
    if (this.#host !== undefined) {
      this.#host.end('replaced');
      this.#tellGuests('host_left');
    }
    this.#host = peer;
    peer.send(joined);
    for (const guest of this.#guests.keys()) peer.send(notice({ type: 'guest_joined', guest }));
    this.#tellGuests('host_joined');
  }

  removeHost(peer: Peer): void {
    if (this.#host !== peer) return;
    this.#host = undefined;
    this.#tellGuests('host_left');
  }

  addGuest(guest: Guest): void {
    this.#guests.set(guest.number, guest);
    guest.peer.send(joined);
    if (this.#host === undefined) guest.peer.send(notice({ type: 'no_host' }));
    else this.#host.send(notice({ type: 'guest_joined', guest: guest.number }));
  }

  removeGuest(guest: Guest): void {
    if (!this.#guests.delete(guest.number)) return;
    this.#host?.send(notice({ type: 'guest_left', guest: guest.number }));
  }

  // Only the host may, and only for a guest of its own room.
  drop(from: Peer, number: number): void {
    const guest = this.#host === from ? this.#guests.get(number) : undefined;
    if (guest === undefined) return;
    this.removeGuest(guest);
    guest.peer.end('dropped');
  }

  // One data message of the host. Gives the reason if its connection has to end for it.
  fromHost(from: Peer, data: Uint8Array<ArrayBuffer>): Ending | undefined {
    const frame = guestFrame.read(data);
    if (frame === undefined) return 'malformed';
    // None if it has just left, and the host does not know yet.
    const guest = this.#host === from ? this.#guests.get(frame.guest) : undefined;
    if (guest === undefined) return undefined;
    // A slow guest cannot be waited for: the host's other guests would wait with it.
    if (guest.peer.unsent() + frame.sealed.length > this.#options.unsentToGuest) {
      this.removeGuest(guest);
      guest.peer.cut();
    } else {
      guest.peer.send(frame.sealed);
    }
    return undefined;
  }

  // One data message of a guest. With no host it is lost; the guest has been told there is none.
  fromGuest(guest: Guest, sealed: Uint8Array<ArrayBuffer>): Ending | undefined {
    if (sealed.length === 0) return 'malformed';
    if (sealed.length > limits.frame) return 'too_large';
    if (this.#host === undefined) return undefined;
    // The host is not cut off for being slow, or any guest could shut everybody out by sending a
    // lot. The guest that sends too fast waits instead, so each has little in memory.
    const most = this.#options.unsentFromGuest;
    guest.waiting += sealed.length;
    if (guest.waiting > most) guest.peer.pause();
    this.#host.send(guestFrame.write({ guest: guest.number, sealed }), () => {
      guest.waiting -= sealed.length;
      if (guest.waiting <= most) guest.peer.resume();
    });
    return undefined;
  }

  #tellGuests(type: 'host_joined' | 'host_left'): void {
    for (const guest of this.#guests.values()) guest.peer.send(notice({ type }));
  }
}
