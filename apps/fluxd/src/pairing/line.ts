import type { SecureChannel } from '@flux/protocol';

// One connection, as whoever holds it lends it.
export interface Line {
  // May throw if the other end is gone. Then the line is closed.
  send: (data: Uint8Array<ArrayBuffer>) => void;
  // The other end sees that it closed, and never why. Does not throw.
  close: () => void;
  // Whoever is at the other end is a member now, and is stored as one. The line goes on, and what
  // comes is for its holder again, who opens it with this channel. Last, and once.
  joined: (channel: SecureChannel) => void;
}

// What the holder of a line tells about it, until it gets the line back with `joined`.
export interface Stranger {
  data: (data: Uint8Array<ArrayBuffer>) => void;
  gone: () => void;
}
