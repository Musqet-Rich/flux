import type { Frame, MemberType } from '@flux/protocol';

import type { Trouble } from '../line/trouble.ts';
import type { Watched } from './watched.ts';

// All that the app above knows of how it reaches a box (2-messages-versions, 2.3). Below it is
// either the real way (relay, choice of box, encryption, member records, pairing) or a pretend
// fluxd inside the page. Which one is chosen when the app is built.
//
// What whoever is below promises:
// - Frames arrive whole, checked by `channelMessage`, and in the order they were sent. A message of
//   an unknown type is dropped there.
// - A frame sent before the line is up is held until it is. If it never comes up, that is `closed`.
// - `closed` is heard once, and also after 75 seconds of silence. Nothing is heard after it, after
//   `close`, or before `open` has returned.
// - Each `open` may reach another box: the one used last, or the next that is awake. One in `avoid`
//   comes last, so it is reached only if there is no other.
// - Until the member records of a second full box are in, or 5 seconds have passed, `command.send`
//   and `value.set` may be held back (2-messages-versions, 3.1). Only this side knows when.
export interface Seam {
  open: (events: LineEvents, avoid?: readonly string[]) => Line;
  // Everyone in the network, by the member records, which are kept below. Missing in the pretend
  // one, like the next.
  members?: Watched<readonly Member[]> | undefined;
  // Why no box can be reached, if it is more than one that is away.
  trouble?: Watched<Trouble> | undefined;
  // What the operator is asked about the members. Missing in the pretend one.
  questions?: Questions | undefined;
  // This app among the members, and how it removes others. Missing in the pretend one.
  membership?: Membership | undefined;
}

export interface Line {
  send: (frame: Frame) => void;
  close: () => void;
  // The id of the box it has reached, known once there is a hello.
  box: () => string | undefined;
  // The page is looked at again, or has a new network. A line that can only be dead is `closed` at
  // once, and not after 75 seconds.
  check?: ((hasNewNetwork: boolean) => void) | undefined;
}

export interface LineEvents {
  frame: (frame: Frame) => void;
  closed: () => void;
}

export interface Member {
  id: string;
  type: MemberType;
  // What it called itself, if it can be shown.
  name?: string | undefined;
  // The box it was added through, and when, by its record. The time is what the record claims.
  through: string;
  time: number;
  // When the box connected to first heard of it, by the clock of that box (3-security, 3.3). If it is
  // missing, nobody knows, and the app shows nothing about when.
  heard?: number | undefined;
}

export interface Membership {
  // The id of this app.
  self: string;
  // Whom the operator has removed on this app.
  removed: Watched<readonly Removed[]>;
  // Counts at once, and is told to the box in reach. Of those to `keep`, one that was added only
  // through a removed one is added anew in the same step (3-security, 3.3).
  remove: (removal: Removal) => void;
}

export interface Removal {
  members: readonly string[];
  keep: readonly string[];
}

export interface Removed {
  member: Who;
  // A full box, and not the one that is removed, has it on its list. Until then it is not removed.
  isKnown: boolean;
}

export interface Who {
  id: string;
  // Missing if no record says who it is.
  type?: MemberType | undefined;
  name?: string | undefined;
}

// - `new`: this app has learnt of a member. `isLeft`: whoever it was added through was removed, and
//   no box serves it until it is answered.
// - `named`: the boxes `by` say that this member was removed, and that is not settled.
export type Question =
  | { is: 'new'; member: Who; through: Who | undefined; isLeft: boolean }
  | { is: 'named'; member: Who; by: readonly Who[] };

export interface Answer {
  is: 'keep' | 'remove';
  member: string;
}

export interface Questions extends Watched<readonly Question[]> {
  answer: (answer: Answer) => void;
}
