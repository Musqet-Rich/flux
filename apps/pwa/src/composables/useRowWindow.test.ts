import type { FluxEvent } from '@flux/protocol';
import { flushPromises } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { shallowRef, watch } from 'vue';

import { sessionFacts } from '../store/session-facts.ts';
import { useSessionTimeline } from './useSessionTimeline.ts';

// The rows on screen over a log of which only the end is held: what is read back, when, and
// what the store is told to keep.

const row = (seq: number, parent?: string): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type: 'msg.assistant',
  payload: { text: '' },
  ...(parent === undefined ? {} : { parent }),
});
const rows = (to: number, parent?: string): FluxEvent[] =>
  Array.from({ length: to }, (_, n) => row(n + 1, parent));

// The timeline over the last events of `whole`, from `held` on; a read brings in 1,000 more.
const windowed = (whole: FluxEvent[], held: number) => {
  const facts = sessionFacts.empty();
  sessionFacts.take(facts, whole);
  const from = (seq: number) => ({ events: whole.filter((e) => e.seq >= seq), facts });
  const log = shallowRef(from(held));
  const reads: (number | undefined)[] = [];
  const first = (): number => log.value.events[0]?.seq ?? 0;
  const chat = useSessionTimeline(
    () => log.value,
    async (to) => {
      reads.push(to);
      await Promise.resolve();
      if (first() === 1) return false;
      log.value = from(Math.max(1, Math.min(to ?? first(), first() - 1000)));
      return true;
    },
  );
  // The store lets go of what is below the floor the moment it moves.
  watch(
    chat.floor,
    (floor) => {
      log.value = from(Math.max(first(), Math.min(floor ?? held, held)));
    },
    { flush: 'sync' },
  );
  const seen = (): (number | undefined)[] => [
    chat.timeline.value.length,
    chat.timeline.value[0]?.seq,
  ];
  return { chat, seen, reads, first };
};

test('Show earlier reads the log back only when the rows held run out', async () => {
  const { chat, seen, reads, first } = windowed(rows(5000), 4501);
  expect(seen()).toEqual([300, 4701]);
  expect(chat.floor.value).toBe(4701);
  await chat.showEarlier();
  expect(seen()).toEqual([500, 4501]);
  expect(reads).toEqual([]);
  expect(chat.earlier.value).toBe(true);
  const reading = chat.showEarlier();
  expect(chat.loading.value).toBe(true);
  // Nothing may be cut off the front while it is being added to.
  expect(chat.floor.value).toBe(1);
  await reading;
  expect(chat.loading.value).toBe(false);
  expect(seen()).toEqual([700, 4301]);
  expect(first()).toBe(4301);
  // Scrolled up, the rows being read are kept; at the tail again, only what it shows.
  expect(chat.floor.value).toBe(4301);
  chat.trim();
  expect(chat.floor.value).toBe(4701);
});

test('the first event of the log is where Show earlier ends', async () => {
  const { chat, seen } = windowed(rows(700), 501);
  await chat.showEarlier();
  await chat.showEarlier();
  await chat.showEarlier();
  expect(seen()).toEqual([700, 1]);
  expect(chat.earlier.value).toBe(false);
});

test('reveal reads straight back to a row before those held', async () => {
  const { chat, seen, reads } = windowed(rows(5000), 4501);
  await chat.reveal(20);
  expect(reads).toEqual([20]);
  expect(seen()).toEqual([4981, 20]);
});

// The events held can be nearly all a subagent's: main would open on an empty screen.
test('a chat with few rows among those held reads back for more by itself', async () => {
  const whole = [...rows(400), ...Array.from({ length: 2600 }, (_, n) => row(n + 401, 'call-1'))];
  const { chat, seen, reads } = windowed(whole, 1001);
  expect(seen()).toEqual([0, undefined]);
  await flushPromises();
  expect(reads).toHaveLength(1);
  expect(seen()).toEqual([300, 101]);
  expect(chat.filled.value).toBe(1);
});

// Both logs may be held at once, a send under way in the one switched to.
test('a read back for one session leaves another alone', async () => {
  const facts = [sessionFacts.empty(), sessionFacts.empty()] as const;
  const held = rows(5000).slice(4000);
  const log = shallowRef({ events: held, facts: facts[0] });
  const reads: (number | undefined)[] = [];
  const read = Promise.withResolvers<boolean>();
  const chat = useSessionTimeline(
    () => log.value,
    (to) => {
      reads.push(to);
      return read.promise;
    },
  );
  const revealing = chat.reveal(20);
  await flushPromises();
  expect(chat.loading.value).toBe(true);
  log.value = { events: held, facts: facts[1] };
  // Nor does it hold the other's up.
  expect(chat.loading.value).toBe(false);
  read.resolve(true);
  await revealing;
  expect(reads).toEqual([20]);
  expect(chat.timeline.value[0]?.seq).toBe(4701);
});

test("a subagent's chat has nothing before its task started", async () => {
  const task = { taskId: 't', toolUseId: 'call-1', description: 'd', background: false };
  const whole = [...rows(3000), { ...row(3001), type: 'task.started', payload: task }];
  const { chat, reads } = windowed([...whole, row(3002, 'call-1')], 2501);
  chat.select('call-1');
  await flushPromises();
  expect(chat.earlier.value).toBe(false);
  expect(reads).toEqual([]);
});

// At the tail, a chat whose rows are far apart would otherwise hold everything between them.
test('at the tail the store is asked to keep no more than the bound', () => {
  const sparse = Array.from({ length: 30 }, (_, n) => [
    ...rows(1000, 'call-1')
      .slice(1)
      .map((e) => row(n * 1000 + e.seq - 1, 'call-1')),
    row(n * 1000 + 1000),
  ]).flat();
  const { chat } = windowed(sparse, 1);
  expect(chat.floor.value).toBe(20_001);
  chat.follow(false);
  expect(chat.floor.value).toBe(1);
});
