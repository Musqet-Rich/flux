import type { Requests } from '@flux/protocol';
import { entry, ids, requests } from '@flux/protocol';

import type { LogStore, Taken } from './log-store.ts';

// Copying between this box and every box it is connected to (1-log, 3.2). It is an exchange of
// messages only: `Line` sends them, and whoever holds the connections calls in with what arrives.
// It has no clock. Silence, a refused member and the wait are for the caller, who then says `left`.
//
// Each side says what it holds, and asks for what it lacks: one page at a time of each log, from
// any box that has it. New entries are sent as they are written.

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

type Have = Requests['log.have']['result'] | null;
type Page = Requests['log.page']['result'] | null;

export interface Copier {
  // A connection to a member that is to be served, after the member records were exchanged.
  met: (peer: string) => void;
  left: (peer: string) => void;
  // What to answer to a peer. Nothing if it may not ask, as a limited member may not.
  have: (peer: string, theirs: Requests['log.have']['params']) => Have;
  page: (peer: string, asked: Requests['log.page']['params']) => Page;
  // `result` is nothing if it answered with an error.
  answered: (peer: string, ask: Ask, result: unknown) => void;
  // Entries it sent without being asked.
  told: (peer: string, entries: readonly string[]) => void;
  // After `append`.
  wrote: (entries: readonly { log: string; seq: number; text: string }[]) => void;
  // Whether this box holds, for every log, at least what the peer held when they connected.
  isCaughtUp: (peer: string) => boolean;
  // After a full disk: asks again for what is lacking.
  resume: () => void;
}

// Pages asked of one peer at a time. More would fill a slow line and hold up what is live.
const pagesAtOnce = 8;

interface Peer {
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

interface Desk {
  store: LogStore;
  // Whether this box is a full one.
  isFull: boolean;
  box: string;
  line: Line;
  peers: Map<string, Peer>;
}

// Whatever a limited member brings of others is not taken, or it could write in their names.
const mayBring =
  (desk: Desk, peer: Peer) =>
  (log: string): boolean =>
    desk.isFull && (peer.isFull || ids.boxOf(log) === peer.id);

const learn = (desk: Desk, peer: Peer, log: string, last: number): void => {
  if (last <= (peer.holds.get(log) ?? 0)) return;
  peer.holds.set(log, last);
  if (log === desk.store.log || peer.spoilt.has(log) || !mayBring(desk, peer)(log)) return;
  peer.wanted.add(log);
};

// Until it says again that it has more, as after its own copy was damaged and put right.
const giveUpOn = (peer: Peer, log: string, after: number): void => {
  peer.holds.set(log, after);
  peer.goal?.delete(log);
};

const askNext = ({ store, line, peers }: Desk): void => {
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

// The first thing a peer says of what it holds is what this box has to catch up with.
const hear = (desk: Desk, peer: Peer, held: Record<string, number>): void => {
  for (const [log, last] of Object.entries(held)) learn(desk, peer, log, last);
  peer.goal ??= new Map([...peer.wanted].map((log) => [log, peer.holds.get(log) ?? 0]));
};

// Its own entries that it lost, such as after a restore. One page, and the next when that is
// answered.
const giveBack = ({ store, line }: Desk, peer: Peer): void => {
  if (peer.isFull) return;
  const lost = Object.entries(store.held()).find(
    ([log, last]) => ids.boxOf(log) === peer.id && last > (peer.holds.get(log) ?? 0),
  );
  if (lost === undefined) return;
  const own = store.after(lost[0], peer.holds.get(lost[0]) ?? 0);
  line.ask(peer.id, { method: 'give', params: { own } });
};

interface Text {
  log: string;
  seq: number;
  text: string;
}

// To every full box that is not known to have them. A limited member copies nobody's logs.
const tellOthers = ({ line, peers }: Desk, entries: readonly Text[]): void => {
  for (const peer of peers.values()) {
    if (!peer.isFull) continue;
    const news = entries.filter(({ log, seq }) => seq > (peer.holds.get(log) ?? 0));
    if (news.length === 0) continue;
    line.tell(
      peer.id,
      news.map(({ text }) => text),
    );
  }
};

// What came as a page may be long, so the others hear only that it is here, and ask.
const announce = ({ line, peers }: Desk, log: string, last: number): void => {
  for (const peer of peers.values()) {
    if (!peer.isFull || last <= (peer.holds.get(log) ?? 0)) continue;
    line.ask(peer.id, { method: 'log.have', params: { logs: { [log]: last } } });
  }
};

const isRefusal = (one: Taken): boolean =>
  !['taken', 'held', 'gap', 'own', 'not_allowed'].includes(one);

const readPage = (desk: Desk, peer: Peer, log: string, after: number, result: unknown): void => {
  const { store } = desk;
  peer.asking.delete(log);
  if (!requests.isResult('log.page', result)) {
    giveUpOn(peer, log, after);
    return;
  }
  const taken = store.take(result.entries, (of) => of === log);
  const last = store.whole(log);
  if (taken.some((one) => isRefusal(one))) peer.spoilt.add(log);
  // Without the second it would be asked the same for ever.
  if (peer.spoilt.has(log) || last <= after) giveUpOn(peer, log, last);
  learn(desk, peer, log, last);
  if (taken.includes('taken')) announce(desk, log, last);
};

const placeOf = (text: string): Text | undefined => {
  const reading = entry.read(text);
  return reading.ok ? reading.value : undefined;
};

const takeTold = (desk: Desk, peer: Peer, texts: readonly string[]): void => {
  const isAllowed = mayBring(desk, peer);
  const taken = desk.store.take(texts, isAllowed);
  const places = texts.map((text) => placeOf(text));
  for (const place of places) if (place) learn(desk, peer, place.log, place.seq);
  const news = places.filter((place, at) => taken[at] === 'taken');
  tellOthers(
    desk,
    news.filter((place) => place !== undefined),
  );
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
  spoilt: new Set(),
  asking: new Set(),
});

// Nothing for a limited member: it may not ask.
const pageFor = (desk: Desk, peer: Peer | undefined, log: string, after: number): Page => {
  if (peer?.isFull !== true) return null;
  const isShown = desk.isFull || ids.boxOf(log) === desk.box;
  return { entries: isShown ? desk.store.after(log, after) : [] };
};

const haveFor = (desk: Desk, peer: Peer | undefined, theirs: Record<string, number>): Have => {
  if (peer?.isFull !== true) return null;
  hear(desk, peer, theirs);
  askNext(desk);
  return { logs: heldFor(desk) };
};

export const copier = (
  store: LogStore,
  box: string,
  isFull: (box: string) => boolean,
  line: Line,
): Copier => {
  const desk: Desk = { store, box, isFull: isFull(box), line, peers: new Map() };
  const { peers } = desk;
  return {
    met: (id) => {
      peers.set(id, newPeer(id, isFull(id)));
      // A limited member may not ask.
      if (desk.isFull) line.ask(id, { method: 'log.have', params: { logs: heldFor(desk) } });
    },
    left: (id) => {
      // What it was asked for is asked of the others.
      if (peers.delete(id)) askNext(desk);
    },
    have: (id, { logs }) => haveFor(desk, peers.get(id), logs),
    page: (id, { log, after }) => pageFor(desk, peers.get(id), log, after),
    answered: (id, ask, result) => {
      const peer = peers.get(id);
      if (peer === undefined) return;
      hearAnswer(desk, peer, ask, result);
      askNext(desk);
    },
    told: (id, texts) => {
      const peer = peers.get(id);
      if (peer === undefined) return;
      takeTold(desk, peer, texts);
      askNext(desk);
    },
    wrote: (entries) => {
      tellOthers(desk, entries);
    },
    isCaughtUp: (id) => {
      const goal = peers.get(id)?.goal;
      return goal !== undefined && [...goal].every(([log, last]) => store.whole(log) >= last);
    },
    resume: () => {
      askNext(desk);
    },
  };
};
