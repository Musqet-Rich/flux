import type { FluxEvent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { storeInternals } from '../../test/store-internals.ts';
import { createSessionLog } from '../client/create-session-log.ts';
import { factsCache } from './facts-cache.ts';
import type { Cached } from './log-cache.ts';
import { logCache } from './log-cache.ts';
import { logWindow } from './log-window.ts';
import { sessionFacts } from './session-facts.ts';
import type { StoreInternals } from './store-state.ts';

// The whole of a log on the device: what is written of it as it comes in, and what is read back.

const size = logCache.chunkSize;
const ev = (seq: number, type = 'msg.user'): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload: type === 'msg.user' ? { text: `m${seq}` } : { agent: 'claude', data: {} },
});
const run = (from: number, to: number, type?: string): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, n) => ev(from + n, type));

const fresh = (): Cached => ({ facts: sessionFacts.empty(), tail: [] });

// The session's log as the store has it once `cached` was read, and more events for it.
const opened = (i: StoreInternals, cached = fresh()) => {
  const log = createSessionLog('s1', cached.tail.at(-1)?.seq ?? 0);
  logWindow.add(i, log, cached, { thinking: null, context: null, changes: 0 });
  return {
    log,
    receive: (events: FluxEvent[]): void => {
      log.applyPage(events);
      logWindow.publish(i, log);
    },
  };
};
const chunk = (i: StoreInternals, n: number): Promise<unknown> =>
  i.options.storage.get(logCache.key('s1', n));

test('writes only the chunks the new tail touches, after a delay', async () => {
  const { i, timers, fire } = storeInternals();
  const { receive } = opened(i, { facts: sessionFacts.empty(), tail: run(1, size + 1) });
  // The first view is the cache's own events: nothing to write back.
  expect(timers).toHaveLength(0);
  receive([ev(size + 2)]);
  receive([ev(size + 3)]);
  // The second joins the first's write, keeping its time.
  expect(timers).toHaveLength(1);
  fire();
  expect(await chunk(i, 0)).toBeUndefined();
  expect(await chunk(i, 1)).toEqual(run(size + 1, size + 3));
});

// Hundreds of pages may come before the delay is up: they are written as they fill, and only the
// chunk still filling is kept.
test('a long sync is written as it comes', async () => {
  const { i } = storeInternals();
  const { log } = opened(i);
  log.applyPage(run(1, 10 * size + 5));
  logWindow.stage(i, log);
  expect(i.logs.get('s1')?.unsaved).toEqual(run(10 * size + 1, 10 * size + 5));
  expect(await chunk(i, 9)).toHaveLength(size);
});

test('stopping writes what is waiting at once, and forgetting the box drops it', async () => {
  const kept = storeInternals();
  opened(kept.i).receive([ev(1)]);
  for (const open of kept.i.logs.values()) logCache.flush(kept.i, open);
  expect(kept.timers).toHaveLength(0);
  expect(await chunk(kept.i, 0)).toHaveLength(1);
  const dropped = storeInternals();
  opened(dropped.i).receive([ev(1)]);
  for (const open of dropped.i.logs.values()) logCache.cancel(open);
  expect(dropped.timers).toHaveLength(0);
  expect(await chunk(dropped.i, 0)).toBeUndefined();
});

// A cached log of `last` events, every other one left out of its facts, which are saved up to
// `known`.
const cachedLog = async (last: number, known: number) => {
  const { i } = storeInternals();
  const { storage } = i.options;
  const events = run(1, last).map((e) => (e.seq % 2 === 0 ? ev(e.seq, 'raw') : e));
  const chunks = Array.from({ length: Math.ceil(last / size) }, (_, n) =>
    storage.set(logCache.key('s1', n), events.slice(n * size, (n + 1) * size)),
  );
  await Promise.all(chunks);
  const facts = sessionFacts.empty();
  sessionFacts.take(facts, events.slice(0, known));
  await factsCache.save(storage, 'log:s1', facts);
  const reads = vi.spyOn(storage, 'get');
  const chunksRead = (): number =>
    reads.mock.calls.filter(([key]) => /^log:s1:\d+$/u.test(key)).length;
  return { i, events, chunksRead };
};
const kept = (events: FluxEvent[]): FluxEvent[] => events.filter((e) => e.type !== 'raw');

const last = 40 * size + 7;
test.each([last, last - 3, last - size])(
  'reads only the end of a log whose facts are saved up to %i',
  async (known) => {
    const { i, events, chunksRead } = await cachedLog(last, known);
    const { facts, tail } = await logCache.load(i, 's1', 1000);
    expect(tail).toEqual(events.slice(-1000));
    expect(facts.list).toEqual(kept(events));
    expect(facts.lastSeq).toBe(last);
    expect(chunksRead()).toBeLessThanOrEqual(16);
  },
);

test('facts ahead of the cached log are made again from it, and saved', async () => {
  const { i, events } = await cachedLog(last, last);
  const { storage } = i.options;
  await storage.remove(logCache.key('s1', 40));
  const { facts, tail } = await logCache.load(i, 's1', 1000);
  expect(tail).toEqual(events.slice(-1007, -7));
  expect(facts.list).toEqual(kept(events.slice(0, -7)));
  await vi.waitFor(async () => {
    expect((await factsCache.load(storage, 'log:s1')).lastSeq).toBe(last - 7);
  });
});

test('a log with no facts saved is read through once to make them', async () => {
  const { i, events } = await cachedLog(last, 0);
  const { facts, tail } = await logCache.load(i, 's1', 1000);
  expect(tail).toEqual(events.slice(-1000));
  expect(facts.list).toEqual(kept(events));
});

test.each([
  ['missing', undefined],
  ['corrupt', [{ seq: 'bad' }]],
  ['misplaced', run(1, size)],
])('a %s chunk ends the log before it', async (_, value) => {
  const { i } = await cachedLog(last, 0);
  await i.options.storage.set(logCache.key('s1', 3), value);
  expect((await logCache.load(i, 's1', 1000)).tail.at(-1)?.seq).toBe(3 * size);
});

test('a range is read back whole or not at all', async () => {
  const { i, events } = await cachedLog(last, last);
  const { log } = opened(i);
  const open = i.logs.get(log.session);
  expect(open).toBeDefined();
  const range = (from: number, to: number) =>
    logCache.range(i, open as NonNullable<typeof open>, from, to);
  expect(await range(size - 3, 3 * size + 2)).toEqual(events.slice(size - 4, 3 * size + 2));
  await i.options.storage.remove(logCache.key('s1', 1));
  expect(await range(size - 3, 3 * size + 2)).toBeNull();
  expect(await range(last, last + 1)).toBeNull();
});
