import type { Frame, MemberType } from '@flux/protocol';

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
// - Each `open` may reach another box: the one used last, or the next that is awake.
// - Until the member records of a second full box are in, or 5 seconds have passed, `command.send`
//   and `value.set` may be held back (2-messages-versions, 3.1). Only this side knows when.
export interface Seam {
  open: (events: LineEvents) => Line;
  // Missing if there is nothing to add or remove, as in the pretend one. Pairing and its screens
  // are below.
  changeMembers?: ((action: MemberAction) => Promise<void>) | undefined;
}

export interface Line {
  send: (frame: Frame) => void;
  close: () => void;
}

export interface LineEvents {
  frame: (frame: Frame) => void;
  closed: () => void;
}

export type MemberAction = { do: 'add'; type: MemberType } | { do: 'remove'; member: string };
