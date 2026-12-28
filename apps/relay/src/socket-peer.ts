import type { WebSocket } from 'ws';

import type { Peer } from './peer.ts';

// Close codes. A box whose place was taken by another connection with its key gets one of its
// own, so that two programs on one key can tell and need not throw each other out for ever.
const codes = {
  malformed: 1002,
  refused: 1008,
  too_large: 1009,
  dropped: 1008,
  replaced: 4001,
} as const;

// A WebSocket as a room sees it.
export const socketPeer = (socket: WebSocket): Peer => ({
  send: (data, sent) => {
    // On a connection that is closing, `ws` calls back with an error, which says all there is.
    socket.send(data, () => sent?.());
  },
  unsent: () => socket.bufferedAmount,
  pause: () => {
    socket.pause();
  },
  resume: () => {
    socket.resume();
  },
  end: (why) => {
    socket.close(codes[why], why);
  },
  cut: () => {
    socket.terminate();
  },
});
