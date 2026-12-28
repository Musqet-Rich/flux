export type Ending = 'malformed' | 'too_large' | 'refused' | 'dropped' | 'replaced';

// One connection, as a room sees it. The room knows no sockets.
export interface Peer {
  // `gone` is called once, when the data has left the relay's memory: sent, or forgotten because
  // the connection ended. `from` is whose data it is.
  send: (data: string | Uint8Array, gone?: () => void, from?: object) => void;
  // Takes back what waits here from one sender.
  forget: (from: object) => void;
  // Stop and go on reading from it.
  pause: () => void;
  resume: () => void;
  // Closes, and says why unless too much waits for it already. What waits is forgotten at once.
  end: (why: Ending) => void;
  // Closes without a word.
  cut: () => void;
}
