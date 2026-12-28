import type { Requests } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from './log-store.ts';

// What each connected box is known to hold, and asking them for what this box lacks: one page at a
// time of each log. Part of `copier.ts`.

export type Ask =
  | { method: 'log.have'; params: Requests['log.have']['params'] }
  | { method: 'log.page'; params: Requests['log.page']['params'] }
  // To a limited member, which may not ask: entries of its own that it has lost.
  | { method: 'give'; params: { own: string[] } };

export interface Line {
  // The answer comes back by `answered`.
  ask: (peer: string, ask: Ask) => void;
  // The topic `entries`.
  tell: (peer: string, entries: string[]) => void;
}

// Pages asked of one peer at a time. More would fill a slow line and hold up what is live.
const pagesAtOnce = 8;

export interface Peer {
  id: string;
  isFull: boolean;
  // The highest number of each log that it has shown it has.
  holds: Map<string, number>;
  // Logs of which it may have more than this box.
  wanted: Set<string>;
  // Logs of which it sent an entry that no reader takes. Not asked again in this connection.
  spoilt: Set<string>;
  // What it held when it was met, as far as this box still lacks it. Nothing until it said.
  goal?: Map<string, number>;
  asking: Set<string>;
}

export interface Boxes {
  store: LogStore;
  // Whether this box is a full one.
  isFull: boolean;
  isFullBox: (box: string) => boolean;
  line: Line;
  peers: Map<string, Peer>;
}

// Whatever a limited member brings of others is not taken, or it could write in their names.
const mayBring =
  (boxes: Boxes, peer: Peer) =>
  (log: string): boolean =>
    boxes.isFull && (peer.isFull || ids.boxOf(log) === peer.id);

const want = (boxes: Boxes, peer: Peer, log: string): void => {
  if (log === boxes.store.log || peer.spoilt.has(log) || !mayBring(boxes, peer)(log)) return;
  peer.wanted.add(log);
};

const learn = (boxes: Boxes, peer: Peer, log: string, last: number): void => {
  if (last <= (peer.holds.get(log) ?? 0)) return;
  peer.holds.set(log, last);
  want(boxes, peer, log);
};

// Until it says again that it has more, as after its own copy was damaged and put right.
const giveUpOn = (peer: Peer, log: string, after: number): void => {
  peer.holds.set(log, after);
  peer.goal?.delete(log);
};

const askNext = ({ store, line, peers }: Boxes): void => {
  const asked = new Set<string>();
  for (const { asking } of peers.values()) for (const log of asking) asked.add(log);
  for (const peer of peers.values()) {
    for (const log of peer.wanted) {
      if (peer.asking.size >= pagesAtOnce) break;
      if (asked.has(log)) continue;
      const after = store.whole(log);
      if (after >= (peer.holds.get(log) ?? 0)) {
        peer.wanted.delete(log);
      } else {
        asked.add(log);
        peer.asking.add(log);
        line.ask(peer.id, { method: 'log.page', params: { log, after } });
      }
    }
  }
};

export interface Asking {
  mayBring: (peer: Peer) => (log: string) => boolean;
  // The peer may have more of this log than this box.
  want: (peer: Peer, log: string) => void;
  // It has shown that it holds the log up to here.
  learn: (peer: Peer, log: string, last: number) => void;
  giveUpOn: (peer: Peer, log: string, after: number) => void;
  // Asks for what is wanted, as far as it is not under way.
  next: () => void;
}

export const asking = (boxes: Boxes): Asking => ({
  mayBring: (peer) => mayBring(boxes, peer),
  want: (peer, log) => {
    want(boxes, peer, log);
  },
  learn: (peer, log, last) => {
    learn(boxes, peer, log, last);
  },
  giveUpOn,
  next: () => {
    askNext(boxes);
  },
});
