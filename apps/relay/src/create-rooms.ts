import type { BacklogOptions } from './backlog.ts';
import { Backlog } from './backlog.ts';
import type { Ending, Peer } from './peer.ts';
import type { RoomOptions } from './relay-room.ts';
import { RelayRoom } from './relay-room.ts';

// What a connection may do in the room it has joined.
export interface Member {
  // Takes one data message. Gives the reason if the connection has to end for it.
  receive: (data: Uint8Array<ArrayBuffer>) => Ending | undefined;
  // Throws out a guest. A guest cannot.
  drop: (guest: number) => void;
  leave: () => void;
}

export type GuestJoin = { ok: true; member: Member } | { ok: false; error: string };

export interface Rooms {
  joinHost: (name: string, address: string, peer: Peer) => Member;
  joinGuest: (name: string, address: string, peer: Peer) => GuestJoin;
  // How many rooms have somebody in them.
  size: () => number;
  // What waits in all of them, as `frameCost` counts.
  waiting: () => number;
}

export interface RoomsOptions extends RoomOptions, BacklogOptions {
  firstGuest?: number;
}

const highestGuest = 0xff_ff_ff_ff;

// Every room with somebody in it. An empty one is forgotten: the relay remembers nothing.
export const createRooms = (options: RoomsOptions): Rooms => {
  const rooms = new Map<string, RelayRoom>();
  const backlog = new Backlog(options);
  // One count for the whole relay, since a room is forgotten once it is empty. No number is used
  // twice: a late `drop` or frame would reach the wrong guest.
  let nextGuest = options.firstGuest ?? 1;

  const forgetIfEmpty = (name: string, room: RelayRoom): void => {
    if (room.isEmpty() && rooms.get(name) === room) rooms.delete(name);
  };

  const joinHost = (name: string, address: string, peer: Peer): Member => {
    const room = rooms.get(name) ?? new RelayRoom(options, backlog);
    room.addHost(address, peer);
    // Only now: the host that was replaced has left, and may have been the last one there.
    rooms.set(name, room);
    return {
      receive: (data) => room.fromHost(peer, data),
      drop: (guest) => {
        room.drop(peer, guest);
      },
      leave: () => {
        room.removeHost(peer);
        forgetIfEmpty(name, room);
      },
    };
  };

  const joinGuest = (name: string, address: string, peer: Peer): GuestJoin => {
    const room = rooms.get(name) ?? new RelayRoom(options, backlog);
    const refusal = nextGuest > highestGuest ? 'relay_full' : room.refusal(address);
    if (refusal !== undefined) return { ok: false, error: refusal };
    rooms.set(name, room);
    const guest = room.addGuest(nextGuest, address, peer);
    nextGuest += 1;
    const member: Member = {
      receive: (data) => room.fromGuest(guest, data),
      drop: () => {},
      leave: () => {
        room.removeGuest(guest);
        forgetIfEmpty(name, room);
      },
    };
    return { ok: true, member };
  };

  return { joinHost, joinGuest, size: () => rooms.size, waiting: () => backlog.total };
};
