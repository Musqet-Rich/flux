import type { WebSocket } from 'ws';

import type { Outbox } from './outbox.ts';
import type { Peer } from './peer.ts';

// Close codes. A box whose place was taken by another connection with its key gets one of its
// own, so that two programs on one key can tell and need not throw each other out for ever.
// One that is not reading does not get it: it is cut off, and may come back and do the same.
const codes = {
  malformed: 1002,
  refused: 1008,
  too_large: 1009,
  dropped: 1008,
  replaced: 4001,
} as const;

// A WebSocket as a room sees it.
export const socketPeer = (socket: WebSocket, outbox: Outbox): Peer => {
  const cut = (): void => {
    outbox.close();
    socket.terminate();
  };
  return {
    send: (data, sending) => {
      outbox.send(data, sending);
    },
    forget: (from) => {
      outbox.forget(from);
    },
    pause: () => {
      socket.pause();
    },
    resume: () => {
      socket.resume();
    },
    end: (why) => {
      // A goodbye would come after what `ws` holds already, and `ws` waits 30 seconds for the
      // answer. Somebody who does not read gives none.
      if (outbox.isHolding) {
        cut();
        return;
      }
      outbox.close();
      socket.close(codes[why], why);
    },
    cut,
  };
};
