import type { FluxEvent } from '@flux/protocol';
import { fluxEvent, guards } from '@flux/protocol';

import { factsCache } from './facts-cache.ts';
import type { SessionFacts } from './session-facts.ts';
import { sessionFacts } from './session-facts.ts';
import type { OpenLog, StoreInternals } from './store-state.ts';

// The device's copy of each opened session's log (architecture.md § PWA), whole, in fixed-size
// chunks at `<cache><session>:<n>`, chunk n holding the events from seq `n * chunkSize + 1`.
// `<cache>` is the open daemon's prefix (pairings.ts, ADR 0037): `log:` for the first, a
// namespace of its own for each other daemon.
//
// Memory holds only a window of the log (log-window.ts), so events pass through here on the way
// in: `append` keeps those of the chunk being filled and writes the rest. A write waits
// `writeDelayMs` after the first event it covers, so a burst costs one write of the chunks it
// touched, not a copy of a chunk per event; a long sync, which would pile up meanwhile, writes
// as it fills `writeSize`. A stopped store writes what is waiting, and a write that never comes
// or fails (the tab closed in the gap, the storage full) costs a re-sync of that tail next boot,
// nothing more. The log's facts (session-facts.ts) are written with it.

const chunkSize = 256;
const writeDelayMs = 500;
const writeSize = 4 * chunkSize;
// Chunks read at once in a pass over the whole log.
const batchSize = 8;

const key = (session: string, chunk: number, cache = 'log:'): string =>
  `${cache}${session}:${chunk}`;
const factsBase = (session: string, cache: string): string => `${cache}${session}`;

const cacheOf = (i: StoreInternals): string => i.pairing?.cache ?? 'log:';

const chunkOf = (seq: number): number => Math.floor((seq - 1) / chunkSize);
const startOf = (chunk: number): number => chunk * chunkSize + 1;

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => {
    clearTimeout(timer);
  };
};

const writeChunks = (i: StoreInternals, open: OpenLog): void => {
  const { unsaved, cache, log } = open;
  const first = unsaved[0];
  if (first === undefined) return;
  for (let n = 0; n < unsaved.length; n += chunkSize) {
    const slice = unsaved.slice(n, n + chunkSize);
    void i.options.storage.set(key(log.session, chunkOf(first.seq + n), cache), slice).catch(() => {
      // A failed cache write costs a re-sync next boot, nothing more.
    });
  }
  open.unsaved = unsaved.slice(unsaved.length - (unsaved.length % chunkSize));
};

const saveFacts = (
  i: StoreInternals,
  session: string,
  cache: string,
  facts: SessionFacts,
): void => {
  void factsCache.save(i.options.storage, factsBase(session, cache), facts).catch(() => {
    // They are made again from the log next boot.
  });
};

const writeAll = (i: StoreInternals, open: OpenLog): void => {
  writeChunks(i, open);
  const facts = i.state.logs[open.log.session]?.facts;
  if (facts !== undefined) saveFacts(i, open.log.session, open.cache, facts);
};

// Queues a write; one already waiting keeps its time, so a log that never pauses still writes
// once a delay. The prefix is the log's own, so a write can only ever land in the cache of the
// daemon whose log it is.
const queueWrite = (i: StoreInternals, open: OpenLog): void => {
  if (open.cancelWrite !== null) return;
  const schedule = i.options.schedule ?? defaultSchedule;
  open.cancelWrite = schedule(() => {
    open.cancelWrite = null;
    writeAll(i, open);
  }, writeDelayMs);
};

// Takes the log's next events.
const append = (i: StoreInternals, open: OpenLog, events: readonly FluxEvent[]): void => {
  for (const event of events) open.unsaved.push(event);
  if (open.unsaved.length >= writeSize) writeChunks(i, open);
  queueWrite(i, open);
};

// Drops the write still waiting, for a store that is forgetting its box.
const cancel = (open: OpenLog): void => {
  open.cancelWrite?.();
  open.cancelWrite = null;
};

// Writes what is waiting now, for a log being let go or a store that is stopping.
const flush = (i: StoreInternals, open: OpenLog): void => {
  if (open.cancelWrite === null) return;
  cancel(open);
  writeAll(i, open);
};

// A chunk as cached, empty when it is missing, corrupt or not where its events belong, so what
// is read stays gapless.
const readChunk = async (
  i: StoreInternals,
  session: string,
  cache: string,
  chunk: number,
): Promise<FluxEvent[]> => {
  const cached = await i.options.storage.get(key(session, chunk, cache)).catch(() => null);
  if (!guards.isArrayOf(cached, fluxEvent.is)) return [];
  return cached.every((event, n) => event.seq === startOf(chunk) + n) ? cached : [];
};

export interface Cached {
  facts: SessionFacts;
  // The newest events cached, no more than were asked for.
  tail: FluxEvent[];
}

// Loads the last `size` events of the cached log and its facts. With facts saved for it only the
// chunks at its end are read, however long it is. Without, or with facts of a log the cache has
// lost the end of, the whole of it is read through once, from the first chunk to the first one
// missing, to make them again; only the last `size` are held meanwhile.
const load = async (i: StoreInternals, session: string, size: number): Promise<Cached> => {
  const cache = cacheOf(i);
  const walk = async (
    facts: SessionFacts,
    from: number,
    held: FluxEvent[] = [],
  ): Promise<FluxEvent[]> => {
    const batch = await Promise.all(
      Array.from({ length: batchSize }, (_, n) => readChunk(i, session, cache, from + n)),
    );
    const end = batch.findIndex((events) => events.length < chunkSize);
    const events = batch.slice(0, end === -1 ? batchSize : end + 1).flat();
    sessionFacts.take(facts, events);
    const tail = [...held, ...events].slice(-size);
    return end === -1 ? walk(facts, from + batchSize, tail) : tail;
  };
  const saved = await factsCache.load(i.options.storage, factsBase(session, cache));
  const { lastSeq } = saved;
  if (lastSeq > 0) {
    const tail = await walk(saved, chunkOf(Math.max(1, lastSeq - size + 1)));
    if ((tail.at(-1)?.seq ?? 0) >= lastSeq) return { facts: saved, tail };
  }
  const facts = sessionFacts.empty();
  const tail = await walk(facts, 0);
  if (tail.length > 0) saveFacts(i, session, cache, facts);
  return { facts, tail };
};

// The events from `from` to `to`, or null when the cache does not have every one of them.
const range = async (
  i: StoreInternals,
  open: OpenLog,
  from: number,
  to: number,
): Promise<FluxEvent[] | null> => {
  const first = chunkOf(from);
  const chunks = await Promise.all(
    Array.from({ length: chunkOf(to) - first + 1 }, (_, n) =>
      readChunk(i, open.log.session, open.cache, first + n),
    ),
  );
  const events = chunks.flat().filter((event) => event.seq >= from && event.seq <= to);
  return events.length === to - from + 1 ? events : null;
};

// A log's side of the cache as it opens, `tail` being what the cache has the end of.
const attach = (
  i: StoreInternals,
  tail: readonly FluxEvent[],
): Pick<OpenLog, 'cache' | 'unsaved' | 'cancelWrite'> => {
  const last = tail.at(-1)?.seq ?? 0;
  const from = startOf(chunkOf(last + 1));
  return {
    cache: cacheOf(i),
    unsaved: tail.filter((event) => event.seq >= from),
    cancelWrite: null,
  };
};

export const logCache: {
  key: typeof key;
  chunkSize: number;
  chunkStart: (seq: number) => number;
  append: typeof append;
  queueWrite: typeof queueWrite;
  cancel: typeof cancel;
  flush: typeof flush;
  load: typeof load;
  range: typeof range;
  attach: typeof attach;
} = {
  key,
  chunkSize,
  chunkStart: (seq) => startOf(chunkOf(seq)),
  append,
  queueWrite,
  cancel,
  flush,
  load,
  range,
  attach,
};
