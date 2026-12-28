import { guestFrame } from '@flux/protocol';

import type { GuestJoin, Member, Rooms, RoomsOptions } from '../src/create-rooms.ts';
import type { Peer } from '../src/peer.ts';

// For the rules of a room without sockets. What a peer is sent or told is written down in `got`.

export const numbers: RoomsOptions = {
  guests: 3,
  guestsPerAddress: 2,
  // One waiting message of n bytes counts as 1024 + n.
  waitingForGuest: 3000,
  waitingForHost: 3000,
  mostForHost: 5000,
  waitingPerAddress: 1e9,
  waitingInRelay: 1e9,
};

export interface FakePeer extends Peer {
  got: unknown[];
  // Everything sent so far leaves.
  flush: () => void;
}

export const fakePeer = (): FakePeer => {
  const got: unknown[] = [];
  let waiting: { gone: () => void; from: object | undefined }[] = [];
  const release = (which: (from: object | undefined) => boolean): void => {
    const leaving = waiting.filter(({ from }) => which(from));
    waiting = waiting.filter(({ from }) => !which(from));
    for (const { gone } of leaving) gone();
  };
  const peer: FakePeer = {
    got,
    flush: () => {
      release(() => true);
    },
    send: (data, gone, from) => {
      got.push(typeof data === 'string' ? JSON.parse(data) : [...data]);
      if (gone !== undefined) waiting.push({ gone, from });
    },
    forget: (from) => {
      release((one) => one === from);
    },
    pause: () => {
      got.push('pause');
    },
    resume: () => {
      got.push('resume');
    },
    end: (why) => {
      got.push(why);
      peer.flush();
    },
    cut: () => {
      got.push('cut');
      peer.flush();
    },
  };
  return peer;
};

export const memberOf = (join: GuestJoin): Member => {
  if (!join.ok) throw new TypeError(join.error);
  return join.member;
};

export interface Guest {
  peer: FakePeer;
  member: Member;
}

export const addGuest = (rooms: Rooms, address = 'a', room = 'room'): Guest => {
  const peer = fakePeer();
  const member = memberOf(rooms.joinGuest(room, address, peer));
  peer.got.length = 0;
  return { peer, member };
};

export const addHost = (rooms: Rooms, room = 'room'): Guest => {
  const peer = fakePeer();
  const member = rooms.joinHost(room, peer);
  peer.got.length = 0;
  return { peer, member };
};

export const frame = (guest: number, ...sealed: number[]): Uint8Array<ArrayBuffer> =>
  guestFrame.write({ guest, sealed: new Uint8Array(sealed) });
