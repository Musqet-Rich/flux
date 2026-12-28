// One connection, as whoever holds it lends it.
export interface Line {
  // May throw if the other end is gone. Then the line is closed.
  send: (data: Uint8Array<ArrayBuffer>) => void;
  // The other end sees that it closed, and never why. Does not throw.
  close: () => void;
}

// What the holder of a line tells about it, until it gets the line back with `joined`. From then on
// it gives what comes to the `channel` it got with it, and what still goes to `data` is lost.
export interface Stranger {
  data: (data: Uint8Array<ArrayBuffer>) => void;
  gone: () => void;
}
