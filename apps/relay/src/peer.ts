export type Ending = 'malformed' | 'too_large' | 'refused' | 'dropped' | 'replaced';

// What the sender of a message hears of it. Each is called once at most.
export interface Sending {
  // Whose data it is.
  from?: object;
  // Its first part is on its way, so from here on only the end of the connection takes it back.
  started?: () => void;
  // It has left the relay's memory: sent, or forgotten.
  gone?: () => void;
}

// One connection, as a room sees it. The room knows no sockets.
export interface Peer {
  send: (data: string | Uint8Array, sending?: Sending) => void;
  // Takes back what waits here from one sender and has not started.
  forget: (from: object) => void;
  // Stop and go on reading from it.
  pause: () => void;
  resume: () => void;
  // Closes, and says why unless too much waits for it already. What waits is forgotten at once.
  end: (why: Ending) => void;
  // Closes without a word.
  cut: () => void;
}
