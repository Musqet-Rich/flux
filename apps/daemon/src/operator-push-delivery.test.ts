import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import { createEventLog } from './create-event-log.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushSchedule } from './create-push-schedule.ts';
import { createPushStore } from './create-push-store.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { operatorCall } from './operator-call.ts';
import { openDatabase } from './open-database.ts';

// When a flux_push rings (ADR 0063 § 3): the logged `push` through the real notifier and push
// schedule (ADR 0060, 0061), wired as create-daemon.ts and open-notifier.ts wire them, with a fake
// clock and the tick called by hand. One per session per 5 minutes; quiet hours hold it until
// they end.

const minute = 60_000;
const noon = new Date(2026, 11, 12, 12, 0).getTime();

type Settings = Parameters<ReturnType<typeof createSettingsStore>['set']>[0];

const setup = async (settings: Settings = {}) => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const where = { repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' };
  sessions.create({ ...where, session: 'd', title: 'Director', harness: 'claude', chain: true });
  const store = createSettingsStore({ db, reposDir: '/r' });
  store.set(settings);
  const push = createPushStore(db);
  const clock = { now: noon };
  const sent: string[] = [];
  const schedule = createPushSchedule({
    pending: push.pending,
    settings: store.get,
    send: (message) => {
      sent.push(`${message.type}: ${message.summary}`);
      return Promise.resolve();
    },
    now: () => clock.now,
  });
  const notifier = await createNotifier({
    push,
    subject: 'mailto:ops@example.com',
    timing: schedule,
  });
  const ringing: Promise<void>[] = [];
  const options = {
    log,
    sessions,
    pushSlot: schedule.pushSlot,
    pushHeld: schedule.holding,
    emit: (event: Parameters<typeof notifier.notify>[0]) => {
      ringing.push(notifier.notify(event).sent);
    },
  };
  // One flux_push from the Director, once its push has been handed on.
  const call = async (text: string) => {
    const result = operatorCall.push(options, { type: 'push', session: 'd', text });
    await Promise.all(ringing);
    return result.held ? 'held' : result.pushed;
  };
  return { call, sent, clock, schedule };
};

test('a flux_push rings once; a second inside 5 minutes is held back, a later one rings', async () => {
  const { call, sent, clock } = await setup();
  expect(await call('prod is down')).toBe(true);
  clock.now = noon + 4 * minute;
  expect(await call('still down')).toBe(false);
  expect(sent).toEqual(['push: prod is down']);
  clock.now = noon + 5 * minute;
  expect(await call('back')).toBe(true);
  expect(sent).toEqual(['push: prod is down', 'push: back']);
});

test('quiet hours hold a flux_push, and it rings when they end', async () => {
  const { call, sent, clock, schedule } = await setup({
    quietHours: { from: '11:00', to: '13:00' },
  });
  expect(await call('disk full')).toBe('held');
  await schedule.tick();
  expect(sent).toEqual([]);
  clock.now = noon + 61 * minute;
  await schedule.tick();
  expect(sent).toEqual(['push: disk full']);
});

test('with notifyOnAsk off a flux_push rings nothing', async () => {
  const { call, sent } = await setup({ notifyOnAsk: false });
  expect(await call('x')).toBe(false);
  expect(sent).toEqual([]);
});
