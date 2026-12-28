import { ids } from '@flux/protocol';

import type { Boxes, Peer } from './asking.ts';
import type { LogStore } from './log-store.ts';

// Entries that the disk of this box has damaged (1-log, 2.4). Every other box that could have a good
// copy is asked for it, whatever it is known to hold. Once each of them has answered and none had
// one, the entry is given up. While one is away this waits for it.

type Place = ReturnType<LogStore['damaged']>[number];

export interface Repairing {
  // A peer has answered what comes after this number of a log, and what it gave is taken.
  answered: (peer: Peer, log: string, after: number) => void;
  // It did not give a page. It is not asked for this one again in this connection.
  failed: (peer: Peer, log: string, after: number) => void;
  // Asks for what is damaged, as far as it is not under way. `gaveUp` is told of each log that goes
  // on now.
  next: (gaveUp: (log: string) => void) => void;
}

interface Desk extends Boxes {
  others: () => readonly string[];
  // Who has no good copy, by place.
  without: Map<string, Set<string>>;
  failed: WeakMap<Peer, Set<string>>;
}

const nameOf = ({ log, seq }: Place): string => `${log} ${seq}`;

// The box that wrote the log has it too, also if it is a limited member.
const isAskedFor = ({ isFullBox }: Desk, box: string, log: string): boolean =>
  isFullBox(box) || ids.boxOf(log) === box;

const ask = (desk: Desk, place: Place): void => {
  const { log, seq } = place;
  const name = nameOf(place);
  const peers = [...desk.peers.values()];
  if (peers.some(({ asking }) => asking.has(log))) return;
  const peer = peers.find(
    (one) =>
      isAskedFor(desk, one.id, log) &&
      desk.without.get(name)?.has(one.id) !== true &&
      desk.failed.get(one)?.has(name) !== true,
  );
  if (peer === undefined) return;
  peer.asking.add(log);
  desk.line.ask(peer.id, { method: 'log.page', params: { log, after: seq - 1 } });
};

const isNowhere = (desk: Desk, place: Place): boolean =>
  desk
    .others()
    .filter((box) => isAskedFor(desk, box, place.log))
    .every((box) => desk.without.get(nameOf(place))?.has(box) === true);

// Says whether there was one. After it there may be another in the same log.
const giveUpOne = (desk: Desk, gaveUp: (log: string) => void): boolean => {
  const place = desk.store.damaged().find((one) => isNowhere(desk, one));
  if (place === undefined) return false;
  desk.store.giveUp(place);
  desk.without.delete(nameOf(place));
  gaveUp(place.log);
  return true;
};

const hearAnswer = (desk: Desk, peer: Peer, place: Place): void => {
  const name = nameOf(place);
  if (desk.store.damaged().some((one) => nameOf(one) === name)) {
    desk.without.set(name, (desk.without.get(name) ?? new Set()).add(peer.id));
  } else {
    desk.without.delete(name);
  }
};

export const repairing = (boxes: Boxes, others: () => readonly string[]): Repairing => {
  const desk: Desk = { ...boxes, others, without: new Map(), failed: new WeakMap() };
  return {
    answered: (peer, log, after) => {
      hearAnswer(desk, peer, { log, seq: after + 1 });
    },
    failed: (peer, log, after) => {
      const places = desk.failed.get(peer) ?? new Set();
      desk.failed.set(peer, places.add(nameOf({ log, seq: after + 1 })));
    },
    next: (gaveUp) => {
      // A limited member may not ask. The full boxes give it what it lacks.
      if (!desk.isFull) return;
      while (giveUpOne(desk, gaveUp));
      for (const place of desk.store.damaged()) ask(desk, place);
    },
  };
};
