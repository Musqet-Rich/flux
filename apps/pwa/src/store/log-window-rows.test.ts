import type { FluxEvent } from '@flux/protocol';
import { flushPromises } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { watch } from 'vue';

import { heldLog } from '../../test/held-log.ts';
import { useSessionTimeline } from '../composables/useSessionTimeline.ts';
import { logWindow } from './log-window.ts';

// The row window over the store itself, which lets go of what the screen does not hold: what is
// read back must not be cut, and read again, for ever.

const rows = (from: number, to: number, parent?: string): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, n) => ({
    seq: from + n,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type: 'msg.assistant',
    payload: { text: '' },
    ...(parent === undefined ? {} : { parent }),
  }));

const stored = (whole: FluxEvent[]) => {
  const log = heldLog(whole);
  const chat = useSessionTimeline(log.view, log.older);
  watch(chat.floor, log.hold, { immediate: true, flush: 'sync' });
  return { ...log, chat, held: () => log.view()?.events.length };
};
const settled = async (reads: unknown[]): Promise<void> => {
  const before = reads.length;
  await flushPromises();
  if (reads.length > before) await settled(reads);
};

test.each([0, 1, 10, 49])(
  'reading back for a chat with few rows stops at a bound with %i found, and is not done again as the log grows',
  async (count) => {
    const whole = [...rows(1, 30_000 - count, 'call-1'), ...rows(30_001 - count, 30_000)];
    const { chat, reads, land, held } = stored(whole);
    await settled(reads);
    expect(reads.length).toBeLessThanOrEqual(5);
    expect(chat.timeline.value).toHaveLength(count);
    const done = reads.length;
    for (let n = 0; n < 12; n += 1) land(rows(30_001 + n * 1000, 31_000 + n * 1000, 'call-1'));
    await settled(reads);
    expect(reads).toHaveLength(done);
    expect(held()).toBeLessThanOrEqual(logWindow.most + logWindow.slack);
    chat.follow(false);
    await settled(reads);
    expect(reads).toHaveLength(done);
  },
);

test('a row landing at the tail while a quote is read back does not undo it', async () => {
  const whole = rows(1, 20_000);
  const { chat, land } = stored(whole);
  const reading = chat.reveal(20);
  land(rows(20_001, 20_001));
  chat.trim();
  await reading;
  expect(chat.timeline.value[0]?.seq).toBe(20);
});

// A task's chat has nothing before its start, which falls anywhere among the stretches read.
const task = (seq: number): FluxEvent =>
  ({
    ...rows(seq, seq)[0],
    type: 'task.started',
    payload: { taskId: 't', toolUseId: 'call-1', description: 'd', background: false },
  }) as FluxEvent;

test.each([
  [3000, 10],
  [3500, 10],
  [3700, 10],
  [3990, 10],
  [3300, 800],
  [3500, 800],
  [3700, 800],
])(
  "a task's chat started at %i with %i rows is read back to its start, once",
  async (at, count) => {
    const whole = [
      ...rows(1, at - 1),
      task(at),
      ...rows(at + 1, at + count, 'call-1'),
      ...rows(at + count + 1, 6000),
    ];
    const { chat, reads } = stored(whole);
    chat.select('call-1');
    await settled(reads);
    await chat.showEarlier();
    await chat.showEarlier();
    await chat.showEarlier();
    await chat.showEarlier();
    await settled(reads);
    expect(chat.timeline.value).toHaveLength(count);
    expect(chat.earlier.value).toBe(false);
    expect(reads.length).toBeLessThanOrEqual(5);
    chat.follow(true);
    await settled(reads);
    expect(chat.earlier.value).toBe(false);
    expect(reads.length).toBeLessThanOrEqual(5);
  },
);
