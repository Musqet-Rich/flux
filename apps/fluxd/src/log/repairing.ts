import { ids } from '@flux/protocol';

import type { Boxes, Peer } from './asking.ts';
import type { LogStore } from './log-store.ts';

// Entries that the disk of this box has damaged (1-log, 2.4). Every other box that could have a good
// copy is asked for it, whatever it is known to hold. Once each of them has answered and none had
// one, the entry is given up. This waits for one that is away and has not answered.

type Place = ReturnType<LogStore['damaged']>[number];

export interface Repairing {
  // Connected again: it may have got a good copy since it answered.
  met: (peer: string) => void;
  // A peer has answered what comes after this number of a log, and what it gave is taken.
  answered: (peer: Peer, log: string, after: number) => void;
  // It did not give a page. It is not asked for this one again in this connection.
  failed: (peer: Peer, log: string, after: number) => void;
  // Asks for what is damaged, as far as it is not under way. `gaveUp` is told of each log that goes
  // on now.
  next: (gaveUp: (log: string) => void) => void;
}

interface Search {
  // Who answered that they have no good copy.
  without: Set<string>;
  // Whose answer was still lacking when this last looked.
  awaited: readonly string[];
}

interface Desk extends Boxes {
  others: () => readonly string[];
  cannotCopy: (box: string) => boolean;
  // By place, for what is damaged now.
  searches: Map<string, Search>;
  // Where to note the answer of each, by place: with the search in which it was asked. If all were
  // asked again since, it may have got a good copy after it answered, and is asked once more.
  asked: WeakMap<Peer, Map<string, Search>>;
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
      desk.searches.get(name)?.without.has(one.id) !== true &&
      desk.failed.get(one)?.has(name) !== true,
  );
  if (peer === undefined) return;
  peer.asking.add(log);
  const search = desk.searches.get(name);
  if (search !== undefined) {
    desk.asked.set(peer, (desk.asked.get(peer) ?? new Map<string, Search>()).set(name, search));
  }
  desk.line.ask(peer.id, { method: 'log.page', params: { log, after: seq - 1 } });
};

// One that copies nothing gives nothing, until it is updated. But what it wrote may be nowhere else.
const isAwaited = (desk: Desk, box: string, log: string): boolean =>
  isAskedFor(desk, box, log) && (ids.boxOf(log) === box || !desk.cannotCopy(box));

// Whoever is removed before it answered may have had a good copy, and may have given it to a box that
// had answered already. So then all are asked again.
const look = (desk: Desk, place: Place): Search => {
  const others = desk.others();
  const before = desk.searches.get(nameOf(place));
  const isStale = before?.awaited.some((box) => !others.includes(box)) === true;
  const without = isStale ? new Set<string>() : (before?.without ?? new Set<string>());
  const awaited = others.filter((box) => isAwaited(desk, box, place.log) && !without.has(box));
  return { without, awaited };
};

// Says whether there was one. After it there may be another in the same log.
const giveUpOne = (desk: Desk, gaveUp: (log: string) => void): boolean => {
  const places = desk.store.damaged();
  // What was put right is forgotten, as it may be damaged again.
  desk.searches = new Map(places.map((place) => [nameOf(place), look(desk, place)]));
  const place = places.find((one) => desk.searches.get(nameOf(one))?.awaited.length === 0);
  if (place === undefined) return false;
  desk.store.giveUp(place);
  gaveUp(place.log);
  return true;
};

export const repairing = (
  boxes: Boxes,
  { others, cannotCopy }: Pick<Desk, 'others' | 'cannotCopy'>,
): Repairing => {
  const desk: Desk = {
    ...boxes,
    others,
    cannotCopy,
    searches: new Map(),
    asked: new WeakMap(),
    failed: new WeakMap(),
  };
  return {
    met: (peer) => {
      for (const { without } of desk.searches.values()) without.delete(peer);
    },
    answered: (peer, log, after) => {
      desk.asked
        .get(peer)
        ?.get(nameOf({ log, seq: after + 1 }))
        ?.without.add(peer.id);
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
