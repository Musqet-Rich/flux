import type { FluxSettings } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { PushClass } from './create-notifier.ts';
import { createPushSchedule } from './create-push-schedule.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';
import { pushPendingStore } from './push-pending-store.ts';

// ADR 0060 § 2: when each class of push goes out, against the real settings and pending stores,
// with a fake clock and the tick called by hand.

const minute = 60_000;
const noon = new Date(2026, 11, 12, 12, 0).getTime();

const setup = (patch: Partial<FluxSettings> = {}, now = noon) => {
  const db = openDatabase(':memory:');
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.set(patch);
  const clock: { now: number; foreground: number | null } = { now, foreground: null };
  const sent: string[] = [];
  const timer = { started: 0, stopped: 0 };
  const make = () =>
    createPushSchedule({
      pending: pushPendingStore(db),
      settings: settings.get,
      foregroundAt: () => clock.foreground,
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
  return { db, clock, sent, timer, make, at, schedule: make() };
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

test('"needs you" with the operator inactive goes at once, then reminds once an hour after', async () => {
  const { schedule, sent, at } = setup();
  await schedule.offer(push('needs', 'n1'));
  expect(sent).toEqual(['n1']);
  await at(schedule, 60 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(schedule, 60 * minute);
  await at(schedule, 300 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('"needs you" while the operator is active waits pushDelayMinutes, then reminds', async () => {
  const { schedule, sent, at } = setup();
  // A write to another session makes the operator active.
  schedule.wrote('s2');
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 15 * minute - 1);
  expect(sent).toEqual([]);
  await at(schedule, 15 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 60 * minute);
  await at(schedule, 300 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('a foreground app or a local script within activeWindowMinutes is activity too', async () => {
  const fore = setup();
  fore.clock.foreground = noon - 9 * minute;
  await fore.schedule.offer(push('needs', 'held'));
  fore.clock.foreground = noon - 10 * minute;
  await fore.schedule.offer(push('needs', 'now', 's2'));
  expect(fore.sent).toEqual(['now']);
  const script = setup();
  script.schedule.scripted();
  await script.schedule.offer(push('needs', 'held'));
  script.clock.now = noon + 10 * minute;
  await script.schedule.offer(push('needs', 'now', 's2'));
  expect(script.sent).toEqual(['now']);
});

test('both windows at 0 give today’s timing: pushed at once however active', async () => {
  const zero = setup({ activeWindowMinutes: 0, pushDelayMinutes: 0 });
  zero.schedule.wrote('s2');
  zero.clock.foreground = noon;
  await zero.schedule.offer(push('needs', 'n1'));
  expect(zero.sent).toEqual(['n1']);
  const noDelay = setup({ pushDelayMinutes: 0 });
  noDelay.schedule.wrote('s2');
  await noDelay.schedule.offer(push('needs', 'n2'));
  expect(noDelay.sent).toEqual(['n2']);
});

test('in quiet hours across midnight it waits for them to end, its reminder counted from then', async () => {
  const late = new Date(2026, 11, 12, 23, 0).getTime();
  const { schedule, sent, at } = setup({ quietHours: { from: '22:00', to: '07:00' } }, late);
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 60 * minute);
  await at(schedule, 8 * 60 * minute - 1);
  expect(sent).toEqual([]);
  await at(schedule, 8 * 60 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 9 * 60 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(schedule, 9 * 60 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('short quiet hours: the reminder counts an hour from the held push, not from arrival', async () => {
  const { schedule, sent, at } = setup({ quietHours: { from: '12:00', to: '12:30' } });
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 30 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 60 * minute);
  await at(schedule, 90 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(schedule, 90 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('held by pushDelayMinutes into quiet hours: the reminder counts from the push', async () => {
  const { schedule, sent, at } = setup({ quietHours: { from: '12:10', to: '12:30' } });
  schedule.wrote('s2');
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 15 * minute);
  expect(sent).toEqual([]);
  await at(schedule, 30 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 90 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(schedule, 90 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('under a mute it waits for the mute to end, then goes once', async () => {
  const { schedule, sent, at } = setup({ mutedUntil: new Date(noon + 120 * minute).toISOString() });
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 90 * minute);
  expect(sent).toEqual([]);
  await at(schedule, 120 * minute);
  await at(schedule, 121 * minute);
  expect(sent).toEqual(['n1']);
});

test('an answer, a write, a device showing the session or an archive drops its pushes', async () => {
  const { schedule, sent, at } = setup();
  schedule.wrote('s0');
  const sessions = ['answered', 'written', 'shown', 'archived', 'kept'];
  await Promise.all(sessions.map((session) => schedule.offer(push('needs', session, session))));
  schedule.cancel('answered');
  schedule.wrote('written');
  schedule.seen('shown');
  schedule.cancel('archived');
  await at(schedule, 15 * minute);
  await at(schedule, 60 * minute);
  expect(sent).toEqual(['kept', 'kept']);
});

test('a reminder is dropped too once its session is seen', async () => {
  const { schedule, sent, at } = setup();
  await schedule.offer(push('needs', 'n1'));
  schedule.seen('s1');
  await at(schedule, 120 * minute);
  expect(sent).toEqual(['n1']);
});

test('a restart neither loses nor repeats a push, and forgets the operator’s activity', async () => {
  const { schedule, sent, make, clock, at, timer } = setup();
  schedule.wrote('s0');
  await schedule.offer(push('needs', 'held'));
  schedule.stop();
  // The daemon is down past the item's due time; the next one sends it once at its start.
  clock.now = noon + 20 * minute;
  const next = make();
  next.start();
  await next.tick();
  expect(sent).toEqual(['held']);
  await next.offer(push('needs', 'fresh', 's2'));
  expect(sent).toEqual(['held', 'fresh']);
  await at(next, 60 * minute);
  expect(sent).toEqual(['held', 'fresh', 'held']);
  next.stop();
  expect(timer).toEqual({ started: 1, stopped: 1 });
});

test('an item whose push and reminder both fell due while the daemon was down goes once', async () => {
  const { schedule, sent, make, clock, at } = setup();
  schedule.wrote('s0');
  await schedule.offer(push('needs', 'n1'));
  clock.now = noon + 180 * minute;
  const next = make();
  await next.tick();
  await next.tick();
  expect(sent).toEqual(['n1']);
  // Its reminder is counted from that push, an hour on.
  await at(next, 240 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(next, 240 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('quiet hours that end while the daemon is down: its reminder counts from the push at start', async () => {
  const { schedule, sent, make, clock, at } = setup(quietNoon);
  await schedule.offer(push('needs', 'n1'));
  schedule.stop();
  clock.now = noon + 150 * minute;
  const next = make();
  await next.tick();
  expect(sent).toEqual(['n1']);
  await at(next, 210 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(next, 210 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('a reminder overdue at start still goes, once', async () => {
  const { schedule, sent, make, clock } = setup();
  await schedule.offer(push('needs', 'n1'));
  clock.now = noon + 180 * minute;
  const next = make();
  await next.tick();
  await next.tick();
  expect(sent).toEqual(['n1', 'n1']);
});

test('pushDelayMinutes above 60: the reminder follows an hour after the push', async () => {
  const { schedule, sent, at } = setup({ pushDelayMinutes: 90 });
  schedule.wrote('s0');
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 90 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 150 * minute - 1);
  expect(sent).toEqual(['n1']);
  await at(schedule, 150 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});

test('a reminder that would fall due exactly at its push goes an hour after it instead', async () => {
  const { schedule, sent, at } = setup({ pushDelayMinutes: 60 });
  schedule.wrote('s0');
  await schedule.offer(push('needs', 'n1'));
  await at(schedule, 60 * minute);
  await at(schedule, 60 * minute);
  expect(sent).toEqual(['n1']);
  await at(schedule, 120 * minute);
  expect(sent).toEqual(['n1', 'n1']);
});
