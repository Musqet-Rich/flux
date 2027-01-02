import type { Frame, MemberType } from '@flux/protocol';
import { join } from 'node:path';

import type { DoorWithDesk, DoorWithDeskOptions } from '../src/connection/door-with-desk.ts';
import { doorWithDesk } from '../src/connection/door-with-desk.ts';
import type { MemberLine, Serve } from '../src/connection/member-line.ts';
import type { RoomEvents } from '../src/connection/room.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import type { Visitor } from './hand-room.ts';
import { handRoom } from './hand-room.ts';
import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';
import type { Person } from './people.ts';
import { person } from './people.ts';
import { tempFolder } from './temp-folder.ts';

// A member whose line has got past the door.
export interface Served {
  line: MemberLine;
  frames: Inbox<Frame>;
  gone: Promise<void>;
}

export interface BoxDoor extends DoorWithDesk {
  box: Box;
  // The file of the member list.
  path: string;
  served: Inbox<Served>;
  warnings: string[];
  warn: (sentence: string) => void;
  // Whoever is approved at this box.
  member: (type?: MemberType) => Promise<Person>;
}

export interface DoorWorld extends BoxDoor {
  events: RoomEvents;
  visit: (who: Person) => Visitor;
  // From here on nothing that is sent leaves, until it is free again.
  jam: () => void;
  free: () => void;
}

// A box with its front door, which has no room yet.
export const doorOfBox = async (options: Partial<DoorWithDeskOptions> = {}): Promise<BoxDoor> => {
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
  const atDoor = doorWithDesk({
    self,
    own,
    members,
    warn,
    serve,
    saidRemoved: () => {},
    ...options,
  });
  return { box, ...atDoor, path: join(folder, 'members.db'), served, warnings, warn, member };
};

// The same, in a room without a relay.
export const doorWorld = async (options: Partial<DoorWithDeskOptions> = {}): Promise<DoorWorld> => {
  const world = await doorOfBox(options);
  const { room, visit, jam, free } = handRoom();
  const events = world.door.host(room);
  return {
    ...world,
    events,
    jam,
    free,
    visit: (who) => visit(who, world.box.pair.publicKey, events),
  };
};
