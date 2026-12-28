export type Ending = 'malformed' | 'too_large' | 'refused' | 'dropped' | 'replaced';

// One connection, as a room sees it. The room knows no sockets.
export interface Peer {
  // `sent` is called once the data has left the relay's memory, also when the connection breaks.
  send: (data: string | Uint8Array, sent?: () => void) => void;
  // Bytes given to `send` that are still in memory.
  unsent: () => number;
  // Stop and go on reading from it.
  pause: () => void;
  resume: () => void;
  // Says goodbye and closes.
  end: (why: Ending) => void;
  // Closes at once and forgets what is unsent.
  cut: () => void;
}
