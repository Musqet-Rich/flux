import type { Requests } from '@flux/protocol';
import { entry, ids, limits, requests } from '@flux/protocol';

import type { Ask, Asking, Boxes, Line, Peer } from './asking.ts';
import { asking } from './asking.ts';
import type { LogStore, Taken } from './log-store.ts';
import type { Repairing } from './repairing.ts';
import { repairing } from './repairing.ts';

// Copying between this box and every box it is connected to (1-log, 3.2). It is an exchange of
// messages only: `Line` sends them, and whoever holds the connections calls in with what arrives.
// It has no clock. Silence, a refused member and the wait are for the caller, who then says `left`.
//
// Each side says what it holds, and asks for what it lacks: one page at a time of each log, from
// any box that has it. New entries are sent as they are written.

type Have = Requests['log.have']['result'] | null;
type Page = Requests['log.page']['result'] | null;

export interface Copier {
  // A connection to a member that is to be served, after the member records were exchanged.
  met: (peer: string) => void;
  left: (peer: string) => void;
  // What to answer to a peer. Nothing if it may not ask, as a limited member may not.
  have: (peer: string, theirs: Requests['log.have']['params']) => Have;
  page: (peer: string, asked: Requests['log.page']['params']) => Page;
  // `result` is nothing if it answered with an error. For `log.have` that is the end of it: nothing
  // is asked of this peer until it asks itself, or the caller says `left` and `met` again.
  answered: (peer: string, ask: Ask, result: unknown) => void;
  // Entries it sent without being asked.
  told: (peer: string, entries: readonly string[]) => void;
  // After `append`.
  wrote: (entries: readonly { log: string; seq: number; text: string }[]) => void;
  // Whether this box holds, for every log, at least what the peer held when they connected.
  isCaughtUp: (peer: string) => boolean;
  // Asks again for what is lacking. To be called when the disk has room again, and whenever a read of
  // the log has found something damaged (`damaged` of the store): nothing else asks for that until
  // the next message comes. And at the change of the day (UTC), when limited members may bring more:
  // until something does that, the next message of anyone does it.
  resume: () => void;
}

// Who is in the network, as this box knows it now.
export interface Members {
  // The id of this box.
  box: string;
  isFull: (box: string) => boolean;
  // The ids of all the others, away or not, limited ones too. What the disk has damaged is given up
  // once none of them has it.
  others: () => readonly string[];
  // Whether this box is known to copy nothing, as one of an older version. It is waited for only in the
  // log that it wrote itself, which may be nowhere else.
  cannotCopy?: (box: string) => boolean;
}

interface Desk extends Boxes {
  box: string;
  later: (step: () => void) => void;
  asking: Asking;
  repairing: Repairing;
}

// The first thing a peer says of what it holds is what this box has to catch up with.
const hear = (desk: Desk, peer: Peer, held: Record<string, number>): void => {
  for (const [log, last] of Object.entries(held)) desk.asking.learn(peer, log, last);
  peer.goal ??= new Map([...peer.wanted].map((log) => [log, peer.holds.get(log) ?? 0]));
};

// If that finds something damaged, another box may have a good copy.
const readAfter = (desk: Desk, log: string, after: number): string[] => {
  const { store, peers } = desk;
  const before = store.whole(log);
  const page = store.after(log, after);
  if (store.whole(log) < before) for (const peer of peers.values()) desk.asking.want(peer, log);
  return page;
};

// Its own entries that it lost, such as after a restore. One page, and the next when that is
// answered.
const giveBack = (desk: Desk, peer: Peer): void => {
  const { store, line } = desk;
  if (peer.isFull) return;
  const lost = Object.entries(store.held()).find(
    ([log, last]) => ids.boxOf(log) === peer.id && last > (peer.holds.get(log) ?? 0),
  );
  if (lost === undefined) return;
  const own = readAfter(desk, lost[0], peer.holds.get(lost[0]) ?? 0);
  // Nothing if the first of them is damaged.
  if (own.length > 0) line.ask(peer.id, { method: 'give', params: { own } });
};

interface Text {
  log: string;
  seq: number;
  text: string;
}

// No message larger than a page, however much was written at once.
const inParts = (entries: readonly Text[]): string[][] => {
  const parts: string[][] = [];
  let size = Infinity;
  for (const { text } of entries) {
    size += Buffer.byteLength(text);
    if (size > limits.entry) {
      parts.push([]);
      size = Buffer.byteLength(text);
    }
    parts.at(-1)?.push(text);
  }
  return parts;
};

// To every full box that is not known to have them. A limited member copies nobody's logs.
const tellOthers = ({ line, peers }: Desk, entries: readonly Text[]): void => {
  for (const peer of peers.values()) {
    if (!peer.isFull) continue;
    const news = entries.filter(({ log, seq }) => seq > (peer.holds.get(log) ?? 0));
    for (const part of inParts(news)) line.tell(peer.id, part);
  }
};

// What came as a page may be long, so the others hear only that it is here, and ask.
const announce = ({ line, peers }: Desk, log: string, last: number): void => {
  for (const peer of peers.values()) {
    if (!peer.isFull || last <= (peer.holds.get(log) ?? 0)) continue;
    line.ask(peer.id, { method: 'log.have', params: { logs: { [log]: last } } });
  }
};

const goOn = (desk: Desk): void => {
  desk.repairing.next((log) => {
    announce(desk, log, desk.store.whole(log));
  });
  desk.asking.next();
};

// What a full box brings is not counted.
const limitedOnly = ({ id, isFull }: Peer): string | undefined => (isFull ? undefined : id);

const isRefusal = (one: Taken): boolean =>
  !['taken', 'held', 'gap', 'own', 'not_allowed', 'over'].includes(one);

const readPage = (desk: Desk, peer: Peer, log: string, after: number, result: unknown): void => {
  const { store } = desk;
  peer.asking.delete(log);
  if (!requests.isResult('log.page', result)) {
    desk.repairing.failed(peer, log, after);
    desk.asking.giveUpOn(peer, log, after);
    return;
  }
  const taken = store.take(result.entries, (of) => of === log, limitedOnly(peer));
  desk.repairing.answered(peer, log, after);
  const last = store.whole(log);
  // No more than it gave. This box may hold more, if what came took the place of a damaged entry.
  const shown = Math.min(last, after + result.entries.length);
  if (taken.some((one) => isRefusal(one))) peer.spoilt.add(log);
  // Without the second it would be asked the same for ever. What is over for today stays wanted.
  const isStuck = last <= after && !taken.includes('over');
  if (peer.spoilt.has(log) || isStuck) desk.asking.giveUpOn(peer, log, shown);
  desk.asking.learn(peer, log, shown);
  if (!taken.includes('taken')) return;
  desk.asking.took(log);
  announce(desk, log, last);
};

const placeOf = (text: string): Text | undefined => {
  const reading = entry.read(text);
  return reading.ok ? reading.value : undefined;
};

const takeTold = (desk: Desk, peer: Peer, texts: readonly string[]): void => {
  const isAllowed = desk.asking.mayBring(peer);
  const places = texts.map((text) => placeOf(text));
  // First, as the disk may be full: `resume` then asks for them.
  for (const place of places) if (place) desk.asking.learn(peer, place.log, place.seq);
  const taken = desk.store.take(texts, isAllowed, limitedOnly(peer));
  const news = places
    .filter((place, at) => taken[at] === 'taken')
    .filter((place) => place !== undefined);
  for (const { log } of news) desk.asking.took(log);
  tellOthers(desk, news);
};

// A limited member shows only its own logs, though it holds no others.
const heldFor = ({ store, isFull, box }: Desk): Record<string, number> =>
  isFull
    ? store.held()
    : Object.fromEntries(Object.entries(store.held()).filter(([log]) => ids.boxOf(log) === box));

const hearAnswer = (desk: Desk, peer: Peer, ask: Ask, result: unknown): void => {
  if (ask.method === 'log.page') {
    readPage(desk, peer, ask.params.log, ask.params.after, result);
  } else if (ask.method === 'log.have') {
    if (!requests.isResult('log.have', result)) return;
    hear(desk, peer, result.logs);
    giveBack(desk, peer);
  } else if (requests.isResult('give', result)) {
    for (const { log, seq } of ask.params.own
      .map((text) => placeOf(text))
      .filter((one) => one !== undefined)) {
      peer.holds.set(log, Math.max(seq, peer.holds.get(log) ?? 0));
    }
    giveBack(desk, peer);
  }
};

const newPeer = (id: string, isFull: boolean): Peer => ({
  id,
  isFull,
  holds: new Map(),
  wanted: new Set(),
  later: new Set(),
  over: undefined,
  spoilt: new Set(),
  asking: new Set(),
});

// Nothing for a limited member: it may not ask.
const pageFor = (desk: Desk, peer: Peer | undefined, log: string, after: number): Page => {
  if (peer?.isFull !== true) return null;
  const isShown = desk.isFull || ids.boxOf(log) === desk.box;
  const entries = isShown ? readAfter(desk, log, after) : [];
  desk.later(() => {
    goOn(desk);
  });
  return { entries };
};

const haveFor = (desk: Desk, peer: Peer | undefined, theirs: Record<string, number>): Have => {
  if (peer?.isFull !== true) return null;
  hear(desk, peer, theirs);
  desk.later(() => {
    goOn(desk);
  });
  return { logs: heldFor(desk) };
};

const atOnce: Desk['later'] = (step) => {
  step();
};

const deskOf = (
  store: LogStore,
  { box, isFull, others, cannotCopy = () => false }: Members,
  line: Line,
  later: Desk['later'],
): Desk => {
  const peers = new Map<string, Peer>();
  const boxes = { store, isFull: isFull(box), isFullBox: isFull, line, peers };
  return {
    ...boxes,
    box,
    later,
    asking: asking(boxes),
    repairing: repairing(boxes, { others, cannotCopy }),
  };
};

export const copier = (
  store: LogStore,
  members: Members,
  line: Line,
  // Runs what follows from a question of a peer. If it throws here, the peer gets no answer.
  later: Desk['later'] = atOnce,
): Copier => {
  const desk = deskOf(store, members, line, later);
  const { peers } = desk;
  const heard = (id: string, take: (peer: Peer) => void): void => {
    const peer = peers.get(id);
    if (peer === undefined) return;
    take(peer);
    goOn(desk);
  };
  return {
    met: (id) => {
      peers.set(id, newPeer(id, desk.isFullBox(id)));
      desk.repairing.met(id);
      // A limited member may not ask.
      if (desk.isFull) line.ask(id, { method: 'log.have', params: { logs: heldFor(desk) } });
    },
    left: (id) => {
      // What it was asked for is asked of the others.
      if (peers.delete(id)) goOn(desk);
    },
    have: (id, { logs }) => haveFor(desk, peers.get(id), logs),
    page: (id, { log, after }) => pageFor(desk, peers.get(id), log, after),
    answered: (id, ask, result) => {
      heard(id, (peer) => {
        hearAnswer(desk, peer, ask, result);
      });
    },
    told: (id, texts) => {
      heard(id, (peer) => {
        takeTold(desk, peer, texts);
      });
    },
    wrote: (entries) => {
      tellOthers(desk, entries);
    },
    isCaughtUp: (id) => {
      const goal = peers.get(id)?.goal;
      return goal !== undefined && [...goal].every(([log, last]) => store.whole(log) >= last);
    },
    resume: () => {
      goOn(desk);
    },
  };
};
