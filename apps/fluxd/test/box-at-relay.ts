import { keyPair, memberId } from '@flux/protocol';
import { afterEach } from 'vitest';

import type { Room, RoomEvents } from '../src/connection/room.ts';
import type { WhyOver } from '../src/connection/relay-socket.ts';
import { RelaySocket } from '../src/connection/relay-socket.ts';
import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';

export interface BoxAtRelay {
  socket: RelaySocket;
  box: string;
  key: string;
  rooms: Inbox<Room>;
  // `joined 3`, `left 3`, `data 3 100`, `over`.
  events: Inbox<string>;
  over: Promise<[WhyOver, number]>;
  isOver: () => boolean;
  // Data that has come is not dealt with until then.
  hold: () => void;
  deal: () => void;
}

const open: RelaySocket[] = [];

afterEach(() => {
  for (const socket of open.splice(0)) socket.close();
});

const listed = (events: Inbox<string>, dealt: () => Promise<void>): RoomEvents => ({
  joined: (guest) => {
    events.put(`joined ${guest}`);
  },
  left: (guest) => {
    events.put(`left ${guest}`);
  },
  data: (guest, sealed) => {
    events.put(`data ${guest} ${sealed.length}`);
    return dealt();
  },
  over: () => {
    events.put('over');
  },
});

// One connection to the relay, and nobody in the room but a list of what happened.
export const boxAtRelay = async (relay: URL): Promise<BoxAtRelay> => {
  const own = await keyPair.make();
  const box = await memberId.of(own.publicKey);
  const [rooms, events] = [inbox<Room>(), inbox<string>()];
  const { promise: over, resolve } = Promise.withResolvers<[WhyOver, number]>();
  let isOver = false;
  let held: PromiseWithResolvers<void> | undefined;
  const socket = new RelaySocket({
    relay,
    box,
    own,
    hosting: (room) => {
      rooms.put(room);
      return listed(events, () => held?.promise ?? Promise.resolve());
    },
    over: (why, seconds) => {
      isOver = true;
      resolve([why, seconds]);
    },
  });
  open.push(socket);
  return {
    socket,
    box,
    key: own.publicKey,
    rooms,
    events,
    over,
    isOver: () => isOver,
    hold: () => {
      held = Promise.withResolvers<void>();
    },
    deal: () => {
      held?.resolve();
      held = undefined;
    },
  };
};
