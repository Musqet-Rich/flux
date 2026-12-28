import type { Frame, MemberType } from '@flux/protocol';
import { join } from 'node:path';

import type { FrontDoorOptions } from '../src/connection/front-door.ts';
import { FrontDoor } from '../src/connection/front-door.ts';
import type { MemberLine, Serve } from '../src/connection/member-line.ts';
import type { Room, RoomEvents } from '../src/connection/room.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';
import type { Person } from './people.ts';
import { person } from './people.ts';
import type { Talk } from './talk.ts';
import { talk } from './talk.ts';
import { tempFolder } from './temp-folder.ts';

type Bytes = Uint8Array<ArrayBuffer>;

// A member whose line has got past the door.
export interface Served {
  line: MemberLine;
  frames: Inbox<Frame>;
  gone: Promise<void>;
}

export interface Visitor extends Talk {
  number: number;
  got: Inbox<Bytes>;
  // The box has thrown it out.
  dropped: Promise<void>;
  isDropped: () => boolean;
  // Hands data to the box, and waits until it is dealt with.
  data: (data: Bytes) => Promise<void>;
}

export interface BoxDoor {
  box: Box;
  // The file of the member list.
  path: string;
  door: FrontDoor;
  served: Inbox<Served>;
  warnings: string[];
  warn: (sentence: string) => void;
  // Whoever is approved at this box.
  member: (type?: MemberType) => Promise<Person>;
}

export interface DoorWorld extends BoxDoor {
  events: RoomEvents;
  visit: (who: Person) => Visitor;
  // From here on nothing that is sent leaves.
  jam: () => void;
}

interface HandRoom {
  room: Room;
  visit: (who: Person, box: string, events: RoomEvents) => Visitor;
  jam: () => void;
}

// A room without a relay.
const handRoom = (): HandRoom => {
  const visitors = new Map<number, { got: Inbox<Bytes>; drop: () => void }>();
  let isJammed = false;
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
        if (!isJammed) left();
      },
      drop: (guest) => {
        visitors.get(guest)?.drop();
      },
    },
    jam: () => {
      isJammed = true;
    },
  };
};

// A box with its front door, which has no room yet.
export const doorOfBox = async (options: Partial<FrontDoorOptions> = {}): Promise<BoxDoor> => {
  const folder = await tempFolder();
  const box = await openBox(folder, () => 1000);
  const warnings: string[] = [];
  const served = inbox<Served>();
  const warn = (sentence: string): void => {
    warnings.push(sentence);
  };
  const serve: Serve = (line) => {
    const frames = inbox<Frame>();
    const { promise: gone, resolve } = Promise.withResolvers<void>();
    served.put({ line, frames, gone });
    return { frame: frames.put, gone: resolve };
  };
  const { id: self, pair: own, members } = box;
  const member = async (type: MemberType = 'app'): Promise<Person> => {
    const who = await person();
    await members.add({ key: who.key, type, name: undefined });
    return who;
  };
  const door = new FrontDoor({ self, own, members, warn, serve, ...options });
  return { box, path: join(folder, 'members.db'), door, served, warnings, warn, member };
};

// The same, in a room without a relay.
export const doorWorld = async (options: Partial<FrontDoorOptions> = {}): Promise<DoorWorld> => {
  const world = await doorOfBox(options);
  const { room, visit, jam } = handRoom();
  const events = world.door.host(room);
  return {
    ...world,
    events,
    jam,
    visit: (who) => visit(who, world.box.pair.publicKey, events),
  };
};
