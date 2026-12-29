import type { PairingDesk } from '../pairing/pairing-desk.ts';
import { pairingDesk } from '../pairing/pairing-desk.ts';
import type { FrontDoorOptions } from './front-door.ts';
import { FrontDoor } from './front-door.ts';

export interface DoorWithDeskOptions extends Omit<FrontDoorOptions, 'stranger'> {
  now?: () => number;
}

export interface DoorWithDesk {
  door: FrontDoor;
  // The one place where a pairing opens. Strangers who call at the door go there, and all who are
  // connected hear of each new member.
  desk: PairingDesk;
}

export const doorWithDesk = ({ now, ...options }: DoorWithDeskOptions): DoorWithDesk => {
  const { self, own, members } = options;
  const desk = pairingDesk(self, {
    own,
    members,
    tell: (news) => {
      door.pass(news);
    },
    ...(now && { now }),
  });
  const door = new FrontDoor({ ...options, stranger: desk.take });
  return { door, desk };
};
