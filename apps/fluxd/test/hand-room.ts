import type { Room, RoomEvents } from '../src/connection/room.ts';
import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';
import type { Person } from './people.ts';
import type { Talk } from './talk.ts';
import { talk } from './talk.ts';

type Bytes = Uint8Array<ArrayBuffer>;

export interface Visitor extends Talk {
  number: number;
  got: Inbox<Bytes>;
  // The box has thrown it out.
  dropped: Promise<void>;
  isDropped: () => boolean;
  // Hands data to the box, and waits until it is dealt with.
  data: (data: Bytes) => Promise<void>;
}

export interface HandRoom {
  room: Room;
  visit: (who: Person, box: string, events: RoomEvents) => Visitor;
  // From here on nothing that is sent leaves, until it is free again.
  jam: () => void;
  free: () => void;
}

// A room without a relay.
export const handRoom = (): HandRoom => {
  const visitors = new Map<number, { got: Inbox<Bytes>; drop: () => void }>();
  let isJammed = false;
  const held: (() => void)[] = [];
  const visit = (who: Person, box: string, events: RoomEvents): Visitor => {
    const number = visitors.size;
    const got = inbox<Bytes>();
    const { promise: dropped, resolve } = Promise.withResolvers<void>();
    let isDropped = false;
    const drop = (): void => {
      isDropped = true;
      resolve();
    };
    visitors.set(number, { got, drop });
    events.joined(number);
    const data = (bytes: Bytes): Promise<void> => events.data(number, bytes);
    const send = (bytes: Bytes): void => {
      void data(bytes);
    };
    const words = talk(who.pair, box, { send, got });
    return { ...words, number, got, dropped, isDropped: () => isDropped, data };
  };
  return {
    visit,
    room: {
      send: (guest, sealed, left) => {
        visitors.get(guest)?.got.put(sealed);
        if (isJammed) held.push(left);
        else left();
      },
      drop: (guest) => {
        visitors.get(guest)?.drop();
      },
    },
    jam: () => {
      isJammed = true;
    },
    free: () => {
      isJammed = false;
      for (const left of held.splice(0)) left();
    },
  };
};
