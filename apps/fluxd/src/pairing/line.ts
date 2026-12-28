// One connection, as whoever holds it lends it.
export interface Line {
  send: (data: Uint8Array<ArrayBuffer>) => void;
  // The other end sees that it closed, and never why.
  close: () => void;
}

// What the holder of a line tells about it.
export interface Stranger {
  data: (data: Uint8Array<ArrayBuffer>) => void;
  gone: () => void;
}
