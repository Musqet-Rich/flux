import type { FluxEvent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { Storage } from '../client/create-memory-storage.ts';
import { createMemoryStorage } from '../client/create-memory-storage.ts';
import { factsCache } from './facts-cache.ts';
import { sessionFacts } from './session-facts.ts';

const base = 'log:s1';
const size = factsCache.chunkSize;

const ev = (seq: number, type = 'msg.user'): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload: type === 'msg.user' ? { text: `m${seq}` } : { files: [] },
});
const run = (from: number, to: number): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, n) => ev(from + n));

const saved = async (last = size + 2) => {
  const storage = createMemoryStorage();
  const facts = sessionFacts.empty();
  sessionFacts.take(facts, [...run(1, last - 1), ev(last, 'files.changed')]);
  await factsCache.save(storage, base, facts);
  return { storage, facts, last };
};

const loadedSeq = async (storage: Storage, cachedSeq: number): Promise<number> => {
  const facts = await factsCache.load(storage, base, cachedSeq);
  expect(facts.list.length === 0).toBe(facts.lastSeq === 0);
  return facts.lastSeq;
};

test.each([0, 10])('reads back what it saved, for a log cached %i further', async (further) => {
  const { storage, facts, last } = await saved();
  const loaded = await factsCache.load(storage, base, last + further);
  expect(loaded.list).toEqual(facts.list);
  expect(loaded.lastSeq).toBe(last);
  expect(sessionFacts.changedFiles(loaded)).toEqual([]);
});

test('facts ahead of the cached log are not used', async () => {
  const { storage, last } = await saved();
  expect(await loadedSeq(storage, last - 1)).toBe(0);
  expect(await loadedSeq(storage, 0)).toBe(0);
});

test('facts of another version are not used, in the head or in a chunk', async () => {
  const head = await saved();
  const old = { version: 0, lastSeq: head.last, count: 0, latest: [] };
  await head.storage.set(factsCache.headKey(base), old);
  expect(await loadedSeq(head.storage, head.last)).toBe(0);
  const chunk = await saved();
  await chunk.storage.set(factsCache.chunkKey(base, 0), { version: 0, events: run(1, size) });
  expect(await loadedSeq(chunk.storage, chunk.last)).toBe(0);
});

const missing = undefined;
const short = { version: 1, events: run(1, 3) };
const corrupt = { version: 1, events: [{ seq: 'bad' }] };

test.each([
  ['missing', missing, 0],
  ['missing', missing, 2],
  ['short', short, 0],
  ['short', short, 1],
  ['corrupt', corrupt, 0],
  ['corrupt', corrupt, 2],
])('facts with a %s chunk are not used', async (_, value, n) => {
  const { storage, last } = await saved(2 * size + 5);
  await storage.set(factsCache.chunkKey(base, n), value);
  expect(await loadedSeq(storage, last)).toBe(0);
});

test('a save writes only the chunks its new tail touches', async () => {
  const { storage, facts, last } = await saved();
  await storage.remove(factsCache.chunkKey(base, 0));
  sessionFacts.take(facts, run(last + 1, last + 2));
  await factsCache.save(storage, base, facts);
  expect(await storage.get(factsCache.chunkKey(base, 0))).toBeUndefined();
  expect(await storage.get(factsCache.chunkKey(base, 1))).toMatchObject({
    events: { length: 3 },
  });
});

// A full or failing device storage: the head must not promise what is not there.
test('a save that fails leaves the old head standing, and the next one covers it', async () => {
  const { storage, facts, last } = await saved();
  sessionFacts.take(facts, run(last + 1, last + size));
  const quota = vi.spyOn(storage, 'set').mockRejectedValueOnce(new Error('quota'));
  await expect(factsCache.save(storage, base, facts)).rejects.toThrow('quota');
  quota.mockRestore();
  const old = await factsCache.load(storage, base, facts.lastSeq);
  expect(old.lastSeq).toBe(last);
  expect(old.list).toEqual(run(1, last - 1));
  await factsCache.save(storage, base, facts);
  expect((await factsCache.load(storage, base, facts.lastSeq)).list).toEqual(facts.list);
});

test('a storage that cannot be read gives empty facts', async () => {
  const { storage, last } = await saved();
  const failing = { ...storage, get: () => Promise.reject(new Error('blocked')) };
  expect(await loadedSeq(failing, last)).toBe(0);
});
