import type { AppPairing } from '../answers/app-pairing.ts';
import { appPairing } from '../answers/app-pairing.ts';
import type { News } from '../members/member-news.ts';
import { type Arrival, arrival } from './arrival.ts';
import type { DoorWithDesk, DoorWithDeskOptions } from './door-with-desk.ts';
import { doorWithDesk } from './door-with-desk.ts';
import type { MemberLine } from './member-line.ts';
import type { OtherBoxesOptions } from './other-boxes.ts';
import { otherBoxes } from './other-boxes.ts';
import type { RelayOfBoxOptions } from './relay-of-box.ts';
import { relayOfBox } from './relay-of-box.ts';

export type BoxRoomOptions = Omit<DoorWithDeskOptions, 'saidRemoved'> &
  Pick<RelayOfBoxOptions, 'relays' | 'store'> &
  Pick<OtherBoxesOptions, 'others' | 'now'>;

export interface BoxRoom {
  // To every member that is connected.
  pass: (news: News) => void;
  desk: DoorWithDesk['desk'];
  // What the app on this line can do about new members.
  pairs: (line: MemberLine) => AppPairing;
  // Whether the box is where a link to it leads.
  arrival: Pick<Arrival, 'isThere' | 'within'>;
  // Lets them come. Gives what ends that, and all their lines with it.
  open: () => () => void;
}

// This box's room at its relay, with the front door in it, and its calls to the other boxes.
export const boxRoom = ({ relays, store, others, ...options }: BoxRoomOptions): BoxRoom => {
  const arrived = arrival(relays);
  const boxes = otherBoxes({
    ...options,
    relays,
    isDue: arrived.isDue,
    others,
    visit: (room, other) => door.visit(room, other),
  });
  const { serve, saidRemoved } = boxes;
  const { door, desk } = doorWithDesk({ ...options, serve, saidRemoved });
  const { self: box, own, warn } = options;
  return {
    desk,
    pairs: ({ send }) => appPairing({ open: desk.open, key: own.publicKey, relays, send, warn }),
    pass: (news) => {
      door.pass(news);
    },
    arrival: arrived,
    open: () => {
      const close = relayOfBox({
        relays,
        store,
        arrival: arrived,
        box,
        own,
        warn,
        hosting: (room) => {
          const events = door.host(room);
          boxes.online();
          return events;
        },
      });
      const endCalls = boxes.open();
      return () => {
        endCalls();
        close();
      };
    },
  };
};
