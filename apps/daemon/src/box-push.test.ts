import { expect, test } from 'vitest';

import { boxPushSeq } from './box-push-seq.ts';
import { boxPush } from './box-push.ts';
import type { ScheduledPush } from './create-notifier.ts';
import { createPushSchedule } from './create-push-schedule.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';
import { pushPendingStore } from './push-pending-store.ts';

// ADR 0060: the box's own pushes are offered to the schedule under a key of their own.

const minute = 60_000;

test('a late idle is progress, anything else "needs you", keyed by the box push seq', async () => {
  const offered: ScheduledPush[] = [];
  const push = boxPush((scheduled) => {
    offered.push(scheduled);
    return Promise.resolve();
  });
  await push({ session: 'c', type: 'held', summary: 'still held' });
  await push({ session: 'dd', type: 'idle', summary: 'idle, nothing queued' });
  expect(offered.map((p) => [p.session, p.seq, p.cls, p.message.type])).toEqual([
    ['c', boxPushSeq, 'needs', 'held'],
    ['dd', boxPushSeq, 'progress', 'idle'],
  ]);
});

// The real schedule and pending store, the operator active, the tick called by hand.
const held = () => {
  const db = openDatabase(':memory:');
  const settings = createSettingsStore({ db, reposDir: '/r' });
  const clock = { now: 0 };
  const sent: string[] = [];
  const schedule = createPushSchedule({
    pending: pushPendingStore(db),
    settings: settings.get,
    foregroundAt: () => null,
    send: (message) => {
      sent.push(message.summary);
      return Promise.resolve();
    },
    now: () => clock.now,
    every: () => () => {},
  });
  schedule.wrote('elsewhere');
  const at = async (ms: number) => {
    clock.now = ms;
    await schedule.tick();
  };
  return { schedule, sent, at, push: boxPush(schedule.offer) };
};

test("a box push never replaces an event's held push; a second box push replaces the first", async () => {
  const { schedule, sent, at, push } = held();
  await schedule.offer({
    session: 's1',
    seq: 5,
    cls: 'needs',
    message: { session: 's1', type: 'notify', summary: 'which schema?' },
  });
  await push({ session: 's1', type: 'restarted', summary: 'first notice' });
  await push({ session: 's1', type: 'held', summary: 'still held' });
  await at(15 * minute);
  expect(sent.toSorted()).toEqual(['still held', 'which schema?']);
});

test('a box push gets no reminder', async () => {
  const { sent, at, push } = held();
  await push({ session: 's1', type: 'storm', summary: 'storm' });
  await at(15 * minute);
  await at(300 * minute);
  expect(sent).toEqual(['storm']);
  // Nor when it goes at once, the operator being inactive by then.
  await push({ session: 's1', type: 'storm', summary: 'again' });
  await at(600 * minute);
  expect(sent).toEqual(['storm', 'again']);
});
