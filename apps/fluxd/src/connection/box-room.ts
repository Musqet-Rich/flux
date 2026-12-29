import type { News } from '../members/member-news.ts';
import type { DoorWithDesk, DoorWithDeskOptions } from './door-with-desk.ts';
import { doorWithDesk } from './door-with-desk.ts';
import type { RelayOfBoxOptions } from './relay-of-box.ts';
import { relayOfBox } from './relay-of-box.ts';

export type BoxRoomOptions = DoorWithDeskOptions & Pick<RelayOfBoxOptions, 'relays' | 'store'>;

export interface BoxRoom {
  // To every member that is connected.
  pass: (news: News) => void;
  desk: DoorWithDesk['desk'];
  // Lets them come. Gives what ends that, and all their lines with it.
  open: () => () => void;
}

// This box's room at its relay, with the front door in it.
export const boxRoom = ({ relays, store, ...options }: BoxRoomOptions): BoxRoom => {
  const { door, desk } = doorWithDesk(options);
  const { self: box, own, warn } = options;
  return {
    desk,
    pass: (news) => {
      door.pass(news);
    },
    open: () => relayOfBox({ relays, store, box, own, warn, hosting: (room) => door.host(room) }),
  };
};
