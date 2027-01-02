import type { AppPairing } from '../answers/app-pairing.ts';
import { appPairing } from '../answers/app-pairing.ts';
import type { News } from '../members/member-news.ts';
import { type Arrival, arrival } from './arrival.ts';
import type { DoorWithDesk, DoorWithDeskOptions } from './door-with-desk.ts';
import { doorWithDesk } from './door-with-desk.ts';
import type { MemberLine } from './member-line.ts';
import type { RelayOfBoxOptions } from './relay-of-box.ts';
import { relayOfBox } from './relay-of-box.ts';

export type BoxRoomOptions = DoorWithDeskOptions & Pick<RelayOfBoxOptions, 'relays' | 'store'>;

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

// This box's room at its relay, with the front door in it.
export const boxRoom = ({ relays, store, ...options }: BoxRoomOptions): BoxRoom => {
  const { door, desk } = doorWithDesk(options);
  const { self: box, own, warn } = options;
  const arrived = arrival(relays);
  return {
    desk,
    pairs: ({ send }) => appPairing({ open: desk.open, key: own.publicKey, relays, send, warn }),
    pass: (news) => {
      door.pass(news);
    },
    arrival: arrived,
    open: () =>
      relayOfBox({
        relays,
        store,
        arrival: arrived,
        box,
        own,
        warn,
        hosting: (room) => door.host(room),
      }),
  };
};
