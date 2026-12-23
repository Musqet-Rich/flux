import type { FluxEvent } from '@flux/protocol';
import { fluxEvent, guards } from '@flux/protocol';

import type { Storage } from '../client/create-memory-storage.ts';
import type { SessionFacts } from './session-facts.ts';
import { sessionFacts } from './session-facts.ts';

// A session's facts (session-facts.ts) as the device keeps them, beside the log they came from:
// chunks of the list at `<base>:facts:<n>`, of which only those the new tail touches are
// rewritten, and a head at `<base>:facts` saying how much of them counts. The head is written
// once its chunks are in, so what it describes is always there; a longer last chunk than it
// says is a write the head never followed, and is cut back to it.
//
// Facts missing a comment would send a message without it, so saved ones are used only when
// they are certainly this log's: anything amiss gives empty ones, which the log then fills.

const chunkSize = 256;
// Raised whenever session-facts.ts keeps something else than before, so facts saved by an older
// app are made again from the log.
const version = 1;

interface Head {
  version: number;
  lastSeq: number;
  count: number;
  latest: [string, FluxEvent][];
}

const isEntry = (value: unknown): value is [string, FluxEvent] =>
  Array.isArray(value) &&
  value.length === 2 &&
  typeof value[0] === 'string' &&
  fluxEvent.is(value[1]);

const isHead = (value: unknown): value is Head =>
  guards.isRecord(value) &&
  value['version'] === version &&
  typeof value['lastSeq'] === 'number' &&
  typeof value['count'] === 'number' &&
  guards.isArrayOf(value['latest'], isEntry);

const headKey = (base: string): string => `${base}:facts`;
const chunkKey = (base: string, chunk: number): string => `${base}:facts:${chunk}`;

const loadChunk = async (storage: Storage, key: string): Promise<FluxEvent[]> => {
  const chunk = await storage.get(key).catch(() => null);
  return guards.isRecord(chunk) &&
    chunk['version'] === version &&
    guards.isArrayOf(chunk['events'], fluxEvent.is)
    ? chunk['events']
    : [];
};

// The saved facts of a log cached up to `cachedSeq`, or empty ones. Facts behind the log are
// good, since the caller takes in the rest; facts ahead of it are of a log the cache has lost.
const load = async (storage: Storage, base: string, cachedSeq: number): Promise<SessionFacts> => {
  const facts = sessionFacts.empty();
  const head = await storage.get(headKey(base)).catch(() => null);
  if (!isHead(head) || head.lastSeq > cachedSeq) return facts;
  const chunks = await Promise.all(
    Array.from({ length: Math.ceil(head.count / chunkSize) }, (_, n) =>
      loadChunk(storage, chunkKey(base, n)),
    ),
  );
  // A short chunk before the last would shift what follows it.
  if (chunks.slice(0, -1).some((chunk) => chunk.length !== chunkSize)) return facts;
  const list = chunks.flat().slice(0, head.count);
  if (list.length !== head.count) return facts;
  // One at a time: a long session has more than one spread can pass.
  for (const event of list) facts.list.push(event);
  for (const [key, event] of head.latest) facts.latest.set(key, event);
  facts.lastSeq = head.lastSeq;
  facts.saved = head.count;
  return facts;
};

// Writes what the facts have gained since they were last saved. Rejects if any of it failed, the
// head then unwritten and the next save covering it again.
const save = async (storage: Storage, base: string, facts: SessionFacts): Promise<void> => {
  const { list, lastSeq, latest, saved } = facts;
  const count = list.length;
  const head: Head = { version, lastSeq, count, latest: [...latest] };
  const writes: Promise<void>[] = [];
  for (let n = Math.floor(saved / chunkSize); n * chunkSize < count; n += 1) {
    const events = list.slice(n * chunkSize, (n + 1) * chunkSize);
    writes.push(storage.set(chunkKey(base, n), { version, events }));
  }
  await Promise.all(writes);
  await storage.set(headKey(base), head);
  facts.saved = Math.max(facts.saved, count);
};

export const factsCache: {
  headKey: typeof headKey;
  chunkKey: typeof chunkKey;
  chunkSize: number;
  load: typeof load;
  save: typeof save;
} = { headKey, chunkKey, chunkSize, load, save };
