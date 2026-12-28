// The box's room at the relay, for as long as one connection to the relay lasts. Guests go by the
// numbers that the relay gives them (2-messages-versions, 2.2).

export interface Room {
  // `left` is called once, when it does not wait here any more: sent, or given up.
  send: (guest: number, sealed: Uint8Array<ArrayBuffer>, left: () => void) => void;
  drop: (guest: number) => void;
}

// What the connection tells whoever is in the room. The relay is not trusted, so any of it may come
// in any order, for any number.
export interface RoomEvents {
  joined: (guest: number) => void;
  left: (guest: number) => void;
  // Never rejects. What has not settled yet counts as waiting, and with too much of that the relay
  // is not read from.
  data: (guest: number, sealed: Uint8Array<ArrayBuffer>) => Promise<void>;
  // The connection has ended, and all guests with it. Last, and once.
  over: () => void;
}
