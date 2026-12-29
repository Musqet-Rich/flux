import type { News } from '../members/member-news.ts';
import type { FrontDoorOptions } from './front-door.ts';
import { FrontDoor } from './front-door.ts';
import type { RelayOfBoxOptions } from './relay-of-box.ts';
import { relayOfBox } from './relay-of-box.ts';

export type BoxRoomOptions = FrontDoorOptions & Pick<RelayOfBoxOptions, 'relays' | 'store'>;

export interface BoxRoom {
  // To every member that is connected.
  pass: (news: News) => void;
  // Lets them come. Gives what ends that, and all their lines with it.
  open: () => () => void;
}

// This box's room at its relay, with the front door in it.
export const boxRoom = ({ relays, store, ...options }: BoxRoomOptions): BoxRoom => {
  const door = new FrontDoor(options);
  const { self: box, own, warn } = options;
  return {
    pass: (news) => {
      door.pass(news);
    },
    open: () => relayOfBox({ relays, store, box, own, warn, hosting: (room) => door.host(room) }),
  };
};
