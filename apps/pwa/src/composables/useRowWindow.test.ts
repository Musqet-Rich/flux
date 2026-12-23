import type { FluxEvent } from '@flux/protocol';
import { flushPromises } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { effectScope, shallowRef } from 'vue';

import { heldLog } from '../../test/held-log.ts';
import { logWindow } from '../store/log-window.ts';
import { sessionFacts } from '../store/session-facts.ts';
import { useSessionTimeline } from './useSessionTimeline.ts';

// The rows on screen over the store's own log, of which it holds only the end: what is read
// back, how often, and that a row once shown is there until the window is trimmed past it.

const rows = (from: number, to: number, parent?: string): FluxEvent[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, n) => ({
    seq: from + n,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type: 'msg.assistant',
    payload: { text: '' },
    ...(parent === undefined ? {} : { parent }),
  }));
const started = (seq: number): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type: 'task.started',
  payload: { taskId: 't', toolUseId: 'call-1', description: 'd', background: false },
});

const stored = (whole: FluxEvent[]) => {
  const log = heldLog(whole);
  const chat = useSessionTimeline(log.view, log.older);
  return {
    ...log,
    chat,
    seen: () => [chat.timeline.value.length, chat.timeline.value[0]?.seq],
    held: () => log.view()?.events.length,
  };
};
const settled = async (reads: unknown[]): Promise<void> => {
  const before = reads.length;
  await flushPromises();
  if (reads.length > before) await settled(reads);
};
const { size, slack } = logWindow;

test('Show earlier reads the log back only when the rows held run out', async () => {
  const { chat, seen, reads, held } = stored(rows(1, 5000));
  expect(seen()).toEqual([300, 4701]);
  for (const count of [500, 700, 900, 1100, 1300, 1500, 1700, 1900]) {
    void chat.showEarlier();
    expect(seen()).toEqual([count, 5001 - count]);
  }
  expect(reads).toEqual([]);
  const reading = chat.showEarlier();
  expect(chat.loading.value).toBe(true);
  await reading;
  expect(chat.loading.value).toBe(false);
  expect(seen()).toEqual([2100, 2901]);
  expect(reads).toEqual([3001]);
  // The rows are the screen's: the store holds what it did.
  expect(held()).toBe(size);
  chat.trim();
  expect(seen()).toEqual([300, 4701]);
});

test('the first event of the log is where Show earlier ends', async () => {
  const { chat, seen } = stored(rows(1, 3000));
  for (const _ of Array.from({ length: 13 })) void chat.showEarlier();
  await chat.showEarlier();
  expect(seen()).toEqual([3000, 1]);
  expect(chat.earlier.value).toBe(false);
});

test('reveal reads back to a row however far, and a row landing meanwhile does not undo it', async () => {
  const { chat, seen, land, reads } = stored(rows(1, 20_000));
  const reading = chat.reveal(20);
  // Once it is under way, enough to move the front of what the store holds.
  await Promise.resolve();
  expect(reads).toHaveLength(1);
  land(rows(20_001, 21_000));
  chat.trim();
  await reading;
  expect(seen()).toEqual([20_981, 20]);
  expect(chat.timeline.value.map((row) => row.seq)).toEqual(rows(20, 21_000).map((r) => r.seq));
  expect(reads.length).toBeLessThanOrEqual(3);
});

// The events held can be nearly all a subagent's: main would open on an empty screen.
test('a chat with few rows among those held reads back for more by itself', async () => {
  const { chat, seen, reads } = stored([...rows(1, 400), ...rows(401, 3000, 'call-1')]);
  expect(seen()).toEqual([0, undefined]);
  await settled(reads);
  expect(reads).toHaveLength(1);
  expect(seen()[0]).toBeGreaterThanOrEqual(50);
  expect(chat.filled.value).toBe(1);
});

test.each([0, 1, 10, 49])(
  'that is done once, and %i rows found stay while a subagent works on',
  async (count) => {
    const whole = [...rows(1, 30_000 - count, 'call-1'), ...rows(30_001 - count, 30_000)];
    const { chat, reads, land, held } = stored(whole);
    await settled(reads);
    expect(reads.length).toBeLessThanOrEqual(8);
    const done = reads.length;
    for (let n = 0; n < 15; n += 1) land(rows(30_001 + n * 1000, 31_000 + n * 1000, 'call-1'));
    chat.trim();
    await settled(reads);
    expect(reads).toHaveLength(done);
    expect(chat.timeline.value).toHaveLength(count);
    expect(held()).toBeLessThanOrEqual(size + slack);
  },
);

// The task starts anywhere among the stretches read, and may be long gone from what is held.
test.each([
  [100, 10, 14_000],
  [3500, 10, 6000],
  [3990, 10, 6000],
  [3300, 800, 6000],
  [3700, 800, 6000],
  [200, 800, 40_000],
])(
  "a task's chat started at %i with %i rows of %i is read back to its start, and stays",
  async (at, count, to) => {
    const { chat, reads, held } = stored([
      ...rows(1, at - 1),
      started(at),
      ...rows(at + 1, at + count, 'call-1'),
      ...rows(at + count + 1, to),
    ]);
    chat.select('call-1');
    await settled(reads);
    for (const _ of Array.from({ length: 6 })) void chat.showEarlier();
    await chat.showEarlier();
    expect(chat.timeline.value).toHaveLength(count);
    expect(chat.earlier.value).toBe(false);
    // No read began at or before the start.
    expect(Math.min(...reads)).toBeGreaterThan(at);
    const done = reads.length;
    chat.trim();
    await settled(reads);
    expect(reads).toHaveLength(done);
    expect(chat.timeline.value).toHaveLength(Math.min(count, 300));
    expect(held()).toBe(size);
  },
);

test('Show earlier on a chat still empty brings a page of rows, not all it read', async () => {
  const { chat, seen, reads } = stored([...rows(1, 3000), ...rows(3001, 16_000, 'call-1')]);
  await settled(reads);
  expect(seen()).toEqual([0, undefined]);
  await chat.showEarlier();
  expect(seen()).toEqual([200, 2801]);
});

const cleared = (seq: number): FluxEvent => ({
  ...started(seq),
  type: 'session.cleared',
  payload: {},
});

// A clear is where the chat opens (ADR 0034), however few rows follow it.
test('a chat with few rows since a clear reads nothing back', async () => {
  const { seen, reads } = stored([...rows(1, 5000, 'call-1'), cleared(5001), ...rows(5002, 5010)]);
  await settled(reads);
  expect(reads).toEqual([]);
  expect(seen()).toEqual([10, 5001]);
});

test('reading back for more rows stops at a clear, and Show earlier goes past it', async () => {
  const { chat, seen, reads } = stored([
    ...rows(1, 14_499),
    cleared(14_500),
    ...rows(14_501, 14_510),
    ...rows(14_511, 26_000, 'call-1'),
  ]);
  await settled(reads);
  await settled(reads);
  expect(seen()[0]).toBe(0);
  await chat.showEarlier();
  chat.trim();
  expect(seen()).toEqual([11, 14_500]);
  await chat.showEarlier();
  expect(seen()).toEqual([211, 14_300]);
  chat.trim();
  expect(seen()).toEqual([11, 14_500]);
});

test('a clear found while reading back for more rows is where the chat opens', async () => {
  const { seen, reads } = stored([
    ...rows(1, 1999, 'call-1'),
    cleared(2000),
    ...rows(2001, 2010),
    ...rows(2011, 11_000, 'call-1'),
  ]);
  await settled(reads);
  expect(seen()).toEqual([11, 2000]);
  expect(Math.min(...reads)).toBeGreaterThan(2000);
});

test('scrolled up, the rows shown stay while the log grows past them', () => {
  const { seen, land, held } = stored(rows(1, 3000));
  for (let n = 0; n < 9; n += 1) land(rows(3001 + n * 1000, 4000 + n * 1000));
  expect(seen()).toEqual([9300, 2701]);
  expect(held()).toBeLessThanOrEqual(size + slack);
});

test('a read back ends with its screen', async () => {
  const log = heldLog(rows(1, 60_000, 'call-1'));
  const scope = effectScope();
  const chat = scope.run(() => useSessionTimeline(log.view, log.older));
  await settled(log.reads);
  const reading = chat?.showEarlier();
  scope.stop();
  await reading;
  expect(log.reads.length).toBeLessThanOrEqual(9);
});

// Both logs may be held at once, a send under way in the one switched to.
test('a read back for one session leaves another alone', async () => {
  const events = rows(4001, 5000);
  const log = shallowRef({ events, facts: sessionFacts.empty() });
  const reads: number[] = [];
  const read = Promise.withResolvers<FluxEvent[]>();
  const chat = useSessionTimeline(
    () => log.value,
    (before) => {
      reads.push(before);
      return read.promise;
    },
  );
  const revealing = chat.reveal(20);
  await flushPromises();
  expect(chat.loading.value).toBe(true);
  log.value = { events, facts: sessionFacts.empty() };
  // Nor does it hold the other's up.
  expect(chat.loading.value).toBe(false);
  read.resolve(rows(3000, 4000));
  await revealing;
  expect(reads).toEqual([4001]);
  expect(chat.timeline.value[0]?.seq).toBe(4701);
});
