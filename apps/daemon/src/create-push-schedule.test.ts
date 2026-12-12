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
  return { db, clock, sent, timer, make, at, pending, settings, schedule: make() };
};

const push = (cls: PushClass, summary: string, session = 's1', seq = 1) => ({
  session,
  seq,
  cls,
  message: { session, type: 'notify', summary },
});

// Quiet hours around noon, so the start is inside them.
const quietNoon = { quietHours: { from: '11:00', to: '13:00' } };

// The per-session urgent limit is taken at log time (push-slots.test.ts).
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
  schedule.cancel('s2');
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
  for (const gone of ['answered', 'written', 'shown', 'archived']) schedule.cancel(gone);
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

// An older build's rows, which no agent chose: a push held while the operator was active and a
// reminder are both dropped unsent (ADR 0061 § 3).
test("an older build's push and reminder rows are dropped unsent", async () => {
  const { schedule, sent, pending } = setup();
  const row = { arrived: noon, due: noon, message: { session: 's1', type: 'ask', summary: 'old' } };
  pending.put({ ...row, session: 's1', seq: 1, cls: 'needs', step: 'push' });
  pending.put({ ...row, session: 's2', seq: 1, cls: 'needs', step: 'reminder' });
  await schedule.tick();
  await schedule.tick();
  expect(sent).toEqual([]);
  expect(pending.due(noon)).toEqual([]);
});

// A looping agent in quiet hours: the session holds one push, its latest, so the morning rings
// once per session.
test('a session holds at most one push: a later one replaces it', async () => {
  const { schedule, sent, at } = setup(quietNoon);
  await schedule.offer(push('needs', 'first'));
  await schedule.offer(push('needs', 'second', 's1', 2));
  await schedule.offer(push('needs', 'other', 's2', 3));
  await at(schedule, 60 * minute);
  expect(sent.toSorted()).toEqual(['other', 'second']);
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

// ADR 0061 § 1.5 and ADR 0042 § 22: no plain slot, and none taken, while notifyOnAsk is off or for
// a routed child, so its notify is logged notPushed.
test('no plain push slot while notifyOnAsk is off or for a routed child', () => {
  const off = setup({ notifyOnAsk: false });
  expect(off.schedule.pushSlot('s1')).toBeNull();
  const db = openDatabase(':memory:');
  const routed = createPushSchedule({
    pending: pushPendingStore(db),
    settings: createSettingsStore({ db, reposDir: '/r' }).get,
    send: () => Promise.resolve(),
    routedChild: (session) => session === 'child',
    now: () => noon,
  });
  expect([routed.pushSlot('child'), routed.pushSlot('top')].map((s) => s !== null)).toEqual([
    false,
    true,
  ]);
});

// An older build kept one held row per item: after an upgrade a session still rings once, with
// its latest, and the rest are dropped unsent.
test("an older build's held rows ring once per session, the latest by arrival", async () => {
  const { schedule, sent, pending } = setup();
  const held = (session: string, seq: number, summary: string, arrived: number, due: number) => {
    pending.put({
      session,
      seq,
      cls: 'needs',
      arrived,
      due,
      step: 'held',
      message: { session, type: 'notify', summary },
    });
  };
  // Due order differs from arrival order, and a tie in arrival is listed lower seq first: the
  // pick must follow neither.
  held('s1', 1, 'latest', noon - 10, noon - 9);
  held('s1', 3, 'first', noon - 30, noon - 1);
  held('s2', 2, 'tie, lower seq', noon - 20, noon - 8);
  held('s2', 4, 'tie, higher seq', noon - 20, noon - 7);
  await schedule.tick();
  await schedule.tick();
  expect(sent.toSorted()).toEqual(['latest', 'tie, higher seq']);
  expect(pending.due(noon)).toEqual([]);
});

// ADR 0061 § 1.4: a push held by quiet hours takes no plain slot, so the next replaces it; out of
// them the limit holds again.
test('inside quiet hours or a mute a push takes no plain slot', () => {
  const quiet = setup(quietNoon);
  const taken = [quiet.schedule.pushSlot('s1'), quiet.schedule.pushSlot('s1')];
  expect(taken.map((slot) => slot !== null)).toEqual([true, true]);
  quiet.clock.now = noon + 120 * 60_000;
  const after = [quiet.schedule.pushSlot('s1'), quiet.schedule.pushSlot('s1')];
  expect(after.map((slot) => slot !== null)).toEqual([true, false]);
});

// ADR 0061 § 1.4 around a mute: a slot taken before it still counts inside it, so a push there
// within 5 minutes is the feed only.
test('a push rung before a mute still holds the slot inside it', () => {
  const { schedule, clock, settings } = setup();
  expect(schedule.pushSlot('s1')).not.toBeNull();
  clock.now = noon + minute;
  settings.set({ mutedUntil: new Date(noon + 2 * minute).toISOString() });
  expect([schedule.pushSlot('s1'), schedule.pushSlot('s2')].map((slot) => slot !== null)).toEqual([
    false,
    true,
  ]);
  clock.now = noon + 5 * minute;
  expect(schedule.pushSlot('s1')).not.toBeNull();
});

// A held push the agent chose that rings when quiet hours end counts as the session's ring: a
// push 30 seconds later is the feed only. A tick inside them stamps nothing. A box notice stamps
// nothing either, whether keyed by the box's seq or, as "everything has stopped" is, by its
// turn's.
test('a chosen held push that rings when quiet hours end holds the slot; a box notice does not', async () => {
  const { schedule, clock, sent, at } = setup(quietNoon);
  expect(schedule.pushSlot('s1')).not.toBeNull();
  await schedule.offer({ ...push('needs', 'overnight'), chosen: true });
  await schedule.offer(push('needs', 'notice', 's2', -1));
  await schedule.offer(push('needs', 'Everything has stopped', 's3', 9));
  await at(schedule, 30 * minute);
  expect([sent, ['s1', 's2', 's3'].map((x) => schedule.pushSlot(x) !== null)]).toEqual([
    [],
    [true, true, true],
  ]);
  await at(schedule, 60 * minute);
  expect(sent.toSorted()).toEqual(['Everything has stopped', 'notice', 'overnight']);
  clock.now = noon + 60 * minute + 30_000;
  expect(['s1', 's2', 's3'].map((x) => schedule.pushSlot(x) !== null)).toEqual([false, true, true]);
  clock.now = noon + 65 * minute;
  expect(schedule.pushSlot('s1')).not.toBeNull();
});

// A live agent push supersedes the session's held one, which the next tick would otherwise send
// after it, older text last.
test('a live chosen push drops the held one, so the tick sends nothing older after it', async () => {
  const { schedule, clock, sent, at } = setup({
    mutedUntil: new Date(noon + minute).toISOString(),
  });
  await schedule.offer({ ...push('needs', 'P1'), chosen: true });
  clock.now = noon + minute + 5_000;
  await schedule.offer({ ...push('needs', 'P2', 's1', 2), chosen: true });
  await at(schedule, minute + 20_000);
  expect(sent).toEqual(['P2']);
});

// The drop is the agent's only: a live box notice (not chosen) leaves the agent's held push,
// which the tick still sends.
test('a live box notice leaves the agent’s held push for the tick', async () => {
  const { schedule, clock, sent, at } = setup({
    mutedUntil: new Date(noon + minute).toISOString(),
  });
  await schedule.offer({ ...push('needs', 'P1'), chosen: true });
  clock.now = noon + minute + 5_000;
  await schedule.offer(push('needs', 'storm', 's1', -1));
  await at(schedule, minute + 20_000);
  expect(sent).toEqual(['storm', 'P1']);
});

// And a live agent push leaves a held box notice, which the tick still sends.
test('a live chosen push leaves a held box notice for the tick', async () => {
  const { schedule, clock, sent, at } = setup({
    mutedUntil: new Date(noon + minute).toISOString(),
  });
  await schedule.offer(push('needs', 'storm', 's1', -1));
  clock.now = noon + minute + 5_000;
  await schedule.offer({ ...push('needs', 'P2', 's1', 2), chosen: true });
  await at(schedule, minute + 20_000);
  expect(sent).toEqual(['P2', 'storm']);
});

// An urgent push rings even in quiet hours, and drops the agent's older held push with it.
test('an urgent push drops the agent’s held push, so it never rings after it', async () => {
  const { schedule, sent, at } = setup(quietNoon);
  await schedule.offer({ ...push('needs', 'P1'), chosen: true });
  await schedule.offer({ ...push('urgent', 'prod down', 's1', 2), chosen: true });
  await at(schedule, 60 * minute);
  expect(sent).toEqual(['prod down']);
});

const message = (session: string) => ({ session, type: 'notify', summary: 'x' });

// The chosen mark survives the store; an older build's row, without it, reads as not chosen.
test('the store keeps the chosen mark, and a row without it is not chosen', () => {
  const { pending } = setup();
  const row = { cls: 'needs' as const, arrived: noon, due: noon, step: 'held' as const };
  pending.put({ ...row, session: 'a', seq: 1, message: message('a'), chosen: true });
  pending.put({ ...row, session: 'b', seq: 1, message: message('b') });
  expect(pending.due(noon).map((p) => [p.session, p.chosen, p.message])).toEqual([
    ['a', true, message('a')],
    ['b', undefined, message('b')],
  ]);
});
