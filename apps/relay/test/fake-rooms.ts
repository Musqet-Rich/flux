import { guestFrame } from '@flux/protocol';

import type { GuestJoin, Member, Rooms, RoomsOptions } from '../src/create-rooms.ts';
import type { Peer, Sending } from '../src/peer.ts';

// For the rules of a room without sockets. What a peer is sent or told is written down in `got`.

export const numbers: RoomsOptions = {
  guests: 3,
  guestsPerAddress: 2,
  lastGuest: 1000,
  // One waiting message of n bytes counts as 1024 + n.
  waitingForGuest: 3000,
  waitingForHost: 3000,
  mostForHost: 5000,
  waitingPerAddress: 1e9,
  waitingInRelay: 1e9,
};

export interface FakePeer extends Peer {
  got: unknown[];
  // Whether each message starts as soon as it is sent.
  isQuick: boolean;
  // The oldest message that has not started does.
  start: () => void;
  // Everything sent so far leaves.
  flush: () => void;
}

export const fakePeer = (): FakePeer => {
  const got: unknown[] = [];
  let waiting: Sending[] = [];
  const started = new Set<Sending>();
  const release = (which: (sending: Sending) => boolean): void => {
    const leaving = waiting.filter((sending) => which(sending));
    waiting = waiting.filter((sending) => !which(sending));
    for (const { gone } of leaving) gone?.();
  };
  const peer: FakePeer = {
    got,
    isQuick: false,
    start: () => {
      const next = waiting.find((sending) => !started.has(sending));
      if (next === undefined) return;
      started.add(next);
      next.started?.();
    },
    flush: () => {
      release(() => true);
    },
    send: (data, sending) => {
      got.push(typeof data === 'string' ? JSON.parse(data) : [...data]);
      if (sending !== undefined) waiting.push(sending);
      if (peer.isQuick) peer.start();
    },
    forget: (from) => {
      release((sending) => sending.from === from && !started.has(sending));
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

export const addHost = (rooms: Rooms, room = 'room', address = 'host'): Guest => {
  const peer = fakePeer();
  const member = rooms.joinHost(room, address, peer);
  peer.got.length = 0;
  return { peer, member };
};

export const frame = (guest: number, ...sealed: number[]): Uint8Array<ArrayBuffer> =>
  guestFrame.write({ guest, sealed: new Uint8Array(sealed) });
