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

// The real schedule and pending store under a mute for the first two hours, the tick called by
// hand.
const held = () => {
  const db = openDatabase(':memory:');
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.set({ mutedUntil: new Date(120 * minute).toISOString() });
  const clock = { now: 0 };
  const sent: string[] = [];
  const schedule = createPushSchedule({
    pending: pushPendingStore(db),
    settings: settings.get,
    send: (message) => {
      sent.push(message.summary);
      return Promise.resolve();
    },
    now: () => clock.now,
    every: () => () => {},
  });
  const at = async (ms: number) => {
    clock.now = ms;
    await schedule.tick();
  };
  return { schedule, sent, at, push: boxPush(schedule.offer) };
};

// A session holds one push at most (ADR 0061): the latest, box push or not.
test('a held box push replaces the session’s held push, and a later one replaces it', async () => {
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
  expect(sent).toEqual([]);
  await at(120 * minute);
  expect(sent).toEqual(['still held']);
});

// ADR 0061 § 2.2: the box's own notices still push themselves, at once outside a mute, and are
// never reminded.
test('a box push goes once, held by a mute, at once after it, never reminded', async () => {
  const { sent, at, push } = held();
  await push({ session: 's1', type: 'storm', summary: 'storm' });
  await at(120 * minute);
  await at(300 * minute);
  expect(sent).toEqual(['storm']);
  await push({ session: 's1', type: 'storm', summary: 'again' });
  expect(sent).toEqual(['storm', 'again']);
  await at(600 * minute);
  expect(sent).toEqual(['storm', 'again']);
});
