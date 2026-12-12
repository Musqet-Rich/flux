import type { FluxSettings } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { PushClass } from './create-notifier.ts';
import { createPushSchedule } from './create-push-schedule.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';
import { pushPendingStore } from './push-pending-store.ts';

// ADR 0060 § 2 as ADR 0061 amends it: when each class of push goes out, against the real
// settings and pending stores, with a fake clock and the tick called by hand.

const minute = 60_000;
const noon = new Date(2026, 11, 12, 12, 0).getTime();

const setup = (patch: Partial<FluxSettings> = {}, now = noon) => {
  const db = openDatabase(':memory:');
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.set(patch);
  const clock = { now };
  const sent: string[] = [];
  const timer = { started: 0, stopped: 0 };
  const make = () =>
    createPushSchedule({
      pending: pushPendingStore(db),
      settings: settings.get,
      send: (message) => {
        sent.push(message.summary);
        return Promise.resolve();
      },
      now: () => clock.now,
      every: () => {
        timer.started += 1;
        return () => {
          timer.stopped += 1;
        };
      },
    });
  // Moves the clock to `ms` after the start and ticks.
  const at = async (schedule: ReturnType<typeof make>, ms: number) => {
    clock.now = now + ms;
    await schedule.tick();
  };
  const pending = pushPendingStore(db);
  return { db, clock, sent, timer, make, at, pending, schedule: make() };
};

const push = (cls: PushClass, summary: string, session = 's1', seq = 1) => ({
  session,
  seq,
  cls,
  message: { session, type: 'notify', summary },
});

// Quiet hours around noon, so the start is inside them.
const quietNoon = { quietHours: { from: '11:00', to: '13:00' } };

// The per-session urgent limit is taken at log time (urgent-slots.test.ts).
test('urgent goes at once, every time, even in quiet hours or a mute', async () => {
  const quiet = setup(quietNoon);
  await quiet.schedule.offer(push('urgent', 'u1'));
  await quiet.schedule.offer(push('urgent', 'u2', 's1', 2));
  const muted = setup({ mutedUntil: new Date(noon + minute).toISOString() });
  await muted.schedule.offer(push('urgent', 'u3'));
  expect([quiet.sent, muted.sent]).toEqual([['u1', 'u2'], ['u3']]);
});

test('progress goes at once, and is dropped, not delayed, in quiet hours or a mute', async () => {
  const open = setup();
  await open.schedule.offer(push('progress', 'p1'));
  expect(open.sent).toEqual(['p1']);
  const quiet = setup(quietNoon);
  await quiet.schedule.offer(push('progress', 'p2'));
  const muted = setup({ mutedUntil: new Date(noon + minute).toISOString() });
  await muted.schedule.offer(push('progress', 'p3'));
  await quiet.at(quiet.schedule, 180 * minute);
  await muted.at(muted.schedule, 180 * minute);
  expect([quiet.sent, muted.sent]).toEqual([[], []]);
});

// ADR 0061 § 3: no hold while the operator is active, and no reminder.
test('"needs you" goes at once, once, however recently the operator wrote', async () => {
  const { schedule, sent, at } = setup();
  schedule.wrote('s2');
  await schedule.offer(push('needs', 'n1'));
  expect(sent).toEqual(['n1']);
  await at(schedule, 60 * minute);
  await at(schedule, 600 * minute);
  expect(sent).toEqual(['n1']);
});

test('in quiet hours across midnight it waits for them to end, then goes once', async () => {
  const late = new Date(2026, 11, 12, 23, 0).getTime();
  const { schedule, sent, at } = setup({ quietHours: { from: '22:00', to: '07:00' } }, late);
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 60 * minute);
  await at(schedule, 8 * 60 * minute - 1);
  expect(sent).toEqual([]);
  await at(schedule, 8 * 60 * minute);
  await at(schedule, 10 * 60 * minute);
  expect(sent).toEqual(['n1']);
});

test('under a mute it waits for the mute to end, then goes once', async () => {
  const { schedule, sent, at } = setup({ mutedUntil: new Date(noon + 120 * minute).toISOString() });
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 90 * minute);
  expect(sent).toEqual([]);
  await at(schedule, 120 * minute);
  await at(schedule, 300 * minute);
  expect(sent).toEqual(['n1']);
});

test('an answer, a write, a device showing the session or an archive drops a held push', async () => {
  const { schedule, sent, at } = setup(quietNoon);
  const sessions = ['answered', 'written', 'shown', 'archived', 'kept'];
  await Promise.all(sessions.map((session) => schedule.offer(push('needs', session, session))));
  schedule.cancel('answered');
  schedule.wrote('written');
  schedule.seen('shown');
  schedule.cancel('archived');
  await at(schedule, 60 * minute);
  expect(sent).toEqual(['kept']);
});

test('a restart neither loses nor repeats a held push', async () => {
  const { schedule, sent, make, clock, timer } = setup(quietNoon);
  await schedule.offer(push('needs', 'held'));
  schedule.stop();
  // The daemon is down past the quiet hours; the next one sends it once at its start.
  clock.now = noon + 150 * minute;
  const next = make();
  next.start();
  await next.tick();
  await next.tick();
  expect(sent).toEqual(['held']);
  next.stop();
  expect(timer).toEqual({ started: 1, stopped: 1 });
});

// An older build's rows: a push held while the operator was active goes when due; a reminder is
// dropped unsent (ADR 0061 § 3.2).
test("an older build's due push goes once and its reminder is dropped unsent", async () => {
  const { schedule, sent, pending } = setup();
  const row = { arrived: noon, due: noon, message: { session: 's1', type: 'ask', summary: 'old' } };
  pending.put({ ...row, session: 's1', seq: 1, cls: 'needs', step: 'push' });
  pending.put({ ...row, session: 's2', seq: 1, cls: 'needs', step: 'reminder' });
  await schedule.tick();
  await schedule.tick();
  expect(sent).toEqual(['old']);
  expect(pending.due(noon)).toEqual([]);
});

// ADR 0061 § 1.4: the plain limit is its own, apart from urgent's.
test('one plain push slot per session per 5 minutes, apart from the urgent slot', () => {
  const { schedule, clock } = setup();
  expect(schedule.urgentSlot('s1')).not.toBeNull();
  expect([schedule.pushSlot('s1'), schedule.pushSlot('s1')].map((s) => s !== null)).toEqual([
    true,
    false,
  ]);
  clock.now = noon + 5 * minute;
  expect([schedule.pushSlot('s1'), schedule.urgentSlot('s1')].map((s) => s !== null)).toEqual([
    true,
    false,
  ]);
});
