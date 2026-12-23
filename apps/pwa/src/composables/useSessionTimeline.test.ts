import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';
import { reactive, ref, shallowReactive, shallowRef, watch } from 'vue';

import { sessionFacts } from '../store/session-facts.ts';
import { useSessionTimeline } from './useSessionTimeline.ts';

// The timeline over a log and the facts the store would keep for it as it grows.
const timelineOf = (events: () => readonly FluxEvent[]) => {
  const log = shallowRef({ events: shallowReactive<FluxEvent[]>([]), facts: sessionFacts.empty() });
  watch(
    [events, () => events().length],
    ([now], [before]) => {
      if (now !== before)
        log.value = { events: shallowReactive<FluxEvent[]>([]), facts: sessionFacts.empty() };
      const tail = now.slice(log.value.events.length);
      sessionFacts.take(log.value.facts, tail);
      log.value.events.push(...tail);
    },
    { immediate: true, flush: 'sync' },
  );
  return useSessionTimeline(() => log.value);
};

const event = (seq: number, type: string, payload: unknown, parent?: string): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
  ...(parent === undefined ? {} : { parent }),
});

// The rows main shows: top-level, and none of the types that live elsewhere on the screen (the
// status bar, the Changes button, the agents strip, the toolbar's chip) or nowhere (`raw`,
// `turn.started`).
test('main lists top-level rows and hides the types that show elsewhere', () => {
  const events = [
    event(1, 'msg.user', { text: 'go' }),
    event(2, 'raw', { agent: 'claude', data: {} }),
    event(3, 'agent.spec', { model: 'claude-fable-5-1', effort: 'high' }),
    event(4, 'rate_limit', { windows: [] }),
    event(5, 'files.changed', { files: [] }),
    event(6, 'task.progress', { taskId: 't', description: 'd' }),
    event(7, 'msg.assistant', { text: 'sub' }, 'call-1'),
    event(8, 'msg.assistant', { text: 'done' }),
    event(9, 'turn.started', { provenance: ['operator'] }),
  ];
  const { timeline, select } = timelineOf(() => events);
  expect(timeline.value.map((e) => e.seq)).toEqual([1, 8]);
  select('call-1');
  expect(timeline.value.map((e) => e.seq)).toEqual([7]);
});

const many = (from: number, to: number): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, i) => event(from + i, 'msg.assistant', { text: '' }));

// The window starts at a row: `trim` sets it to keep the last 300, as the log landing does,
// new rows grow the timeline until the next trim, Show earlier moves it back 200, and `reveal`
// takes it down to a given row.
test('the window holds its top edge until trimmed, widened by a page or to a row', async () => {
  // Reactive, as the store's log is, so a push reaches the computed rows.
  const events = reactive(many(1, 350));
  const chat = timelineOf(() => events);
  const seqs = (): [number, number | undefined] => [
    chat.timeline.value.length,
    chat.timeline.value[0]?.seq,
  ];
  expect(chat.earlier.value).toBe(true);
  expect(seqs()).toEqual([300, 51]);
  events.push(...many(351, 360));
  expect(seqs()).toEqual([310, 51]);
  chat.trim();
  expect(seqs()).toEqual([300, 61]);
  await chat.reveal(61);
  expect(seqs()).toEqual([300, 61]);
  await chat.reveal(999);
  expect(seqs()).toEqual([300, 61]);
  await chat.reveal(40);
  expect(seqs()).toEqual([321, 40]);
  await chat.showEarlier();
  expect(seqs()).toEqual([360, 1]);
  expect(chat.earlier.value).toBe(false);
  chat.trim();
  chat.select(null);
  expect(seqs()).toEqual([300, 61]);
  // A page is 200 rows, not the rest: a long history comes in a tap at a time.
  events.push(...many(361, 900));
  chat.trim();
  expect(seqs()).toEqual([300, 601]);
  await chat.showEarlier();
  expect(chat.earlier.value).toBe(true);
  expect(seqs()).toEqual([500, 401]);
  await chat.showEarlier();
  expect(seqs()).toEqual([700, 201]);
  // A chat with fewer rows than the window shows them all; the count is clamped to the rows.
  chat.select('call-1');
  expect(seqs()).toEqual([0, undefined]);
  events.push(event(901, 'msg.assistant', { text: 'sub' }, 'call-1'));
  expect(seqs()).toEqual([1, 901]);
});

// A cleared context is where main's window opens (ADR 0034): the marker is its first row, a
// clear landing moves the edge down to it, Show earlier and `reveal` still reach past it, and
// the next trim puts the edge back on it. A task's chat has no markers and is unaffected.
test('the window opens at the last Context cleared marker and Show earlier reaches past it', async () => {
  const events = reactive([
    ...many(1, 5),
    event(6, 'session.cleared', {}),
    ...many(7, 9),
    event(10, 'msg.assistant', { text: 'sub' }, 'call-1'),
  ]);
  const chat = timelineOf(() => events);
  const seqs = (): number[] => chat.timeline.value.map((e) => e.seq);
  expect(seqs()).toEqual([6, 7, 8, 9]);
  expect(chat.earlier.value).toBe(true);
  await chat.showEarlier();
  expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  chat.trim();
  expect(seqs()).toEqual([6, 7, 8, 9]);
  await chat.reveal(3);
  expect(seqs()).toEqual([3, 4, 5, 6, 7, 8, 9]);
  events.push(event(11, 'session.cleared', {}), event(12, 'msg.user', { text: 'fresh' }));
  expect(seqs()).toEqual([11, 12]);
  chat.select('call-1');
  expect(seqs()).toEqual([10]);
});

// A cached log lands after the composable is made (the store loads it, then syncs).
test('a log arriving after mount with a marker in it opens at the marker', () => {
  const events = reactive<FluxEvent[]>([]);
  const chat = timelineOf(() => events);
  expect(chat.timeline.value).toEqual([]);
  events.push(...many(1, 3), event(4, 'session.cleared', {}), ...many(5, 6));
  expect(chat.timeline.value.map((e) => e.seq)).toEqual([4, 5, 6]);
  expect(chat.earlier.value).toBe(true);
});

test('a marker further back than the window keeps the window at its size', () => {
  const events = [event(1, 'session.cleared', {}), ...many(2, 400)];
  const chat = timelineOf(() => events);
  chat.trim();
  expect(chat.timeline.value.length).toBe(300);
  expect(chat.earlier.value).toBe(true);
});

// ADR 0042 § 20: a held message reads as held until the box delivers or drops it, kept up as the
// log grows, and the operator's dropped ones come out as offers, oldest first.
test('held messages and the offers for dropped ones follow the log', () => {
  const events = reactive<FluxEvent[]>([
    event(1, 'msg.user', { text: 'a', deferred: true }),
    event(2, 'msg.user', { text: 'b', deferred: true }),
    event(3, 'msg.assistant', { text: 'noted' }),
  ]);
  const { heldOf, offers } = timelineOf(() => events);
  expect(events.map((e) => heldOf(e))).toEqual(['held', 'held', null]);
  events.push(
    event(4, 'write.dropped', { seq: 2, by: 'operator', reason: 'restart' }),
    event(5, 'write.dropped', { seq: 1, by: 'operator', reason: 'restart' }),
  );
  expect(events.slice(0, 2).map((e) => heldOf(e))).toEqual(['dropped', 'dropped']);
  expect(offers.value.map((o) => o.seq)).toEqual([1, 2]);
});

// A message whose turn is `self` (ADR 0042 § 4) is the box's own; the operator's is not.
test('selfOf names the messages a self turn took', () => {
  const events = [
    event(1, 'msg.user', { text: 'go' }),
    event(2, 'turn.started', { provenance: ['operator'] }),
    event(3, 'msg.user', { text: '/compact' }),
    event(4, 'turn.started', { provenance: ['self'] }),
  ];
  const { selfOf } = timelineOf(() => events);
  expect(events.map((e) => selfOf(e))).toEqual([false, false, true, false]);
});

// A wake turn's text (ADR 0042 § 7) is the box's too; main's wake turns go to the timeline, and
// a task's chat has none. A new event that changes no turn hands the timeline the same list.
test("selfOf names a wake turn's text, and wakes are main's", () => {
  const events = reactive([
    event(1, 'wake', { entries: ['e1'], superseded: [] }),
    event(2, 'msg.user', { text: '[flux wake] 1 entries' }),
    event(3, 'turn.started', { provenance: ['wake'], writes: [2] }),
  ]);
  const { selfOf, wakes, select } = timelineOf(() => events);
  expect(selfOf(event(2, 'msg.user', { text: 'x' }))).toBe(true);
  const before = wakes.value;
  expect(before.map((turn) => turn.seq)).toEqual([3]);
  events.push(event(4, 'msg.assistant', { text: 'ok' }));
  expect(wakes.value).toBe(before);
  select('task-1');
  expect(wakes.value).toEqual([]);
  select(null);
  expect(wakes.value.map((turn) => turn.seq)).toEqual([3]);
});

// The session screen is reused across sessions: another session's log refolds from the start,
// and its wake turns replace the last one's even when both folds changed as often.
test("switching to another session's log hands over its wake turns", () => {
  const first = [
    event(1, 'msg.user', { text: 'a' }),
    event(2, 'turn.started', { provenance: ['wake'], writes: [1] }),
  ];
  const second = [
    event(5, 'msg.user', { text: 'b' }),
    event(6, 'turn.started', { provenance: ['wake'], writes: [5] }),
  ];
  const log = ref(first);
  const { wakes, selfOf } = timelineOf(() => log.value);
  expect(wakes.value.map((turn) => turn.seq)).toEqual([2]);
  log.value = second;
  expect(wakes.value.map((turn) => turn.seq)).toEqual([6]);
  expect(selfOf(event(1, 'msg.user', { text: 'a' }))).toBe(false);
});
