import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { createDeviceStore } from '../create-device-store.ts';
import type { PushTiming, ScheduledPush } from '../create-notifier.ts';
import { createNotifier } from '../create-notifier.ts';
import { createPushSchedule } from '../create-push-schedule.ts';
import { createPushStore } from '../create-push-store.ts';
import { openDatabase } from '../open-database.ts';

// ADR 0061 § 2.2 with ADR 0063 § 3: a field marshal's wake turn that rang with flux_push never
// rings again at its end. Its events, judged by the real phone rule (router-harness.ts), go
// through the real notifier, so what reaches the push schedule is what would ring. Tree: fm > g,
// g2; g > c, c2, o.

const note = { level: 'info', summary: 'status: s / needs: none / next: n' } as const;

// A busy tree, so the wake turn's end rings nothing of the box's own (phone-rule.test.ts), then
// `fm`'s silent wake turn with `push` logged in it.
const silentWake = (t: RouterHarness, push: object): void => {
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note] });
  t.wake(
    'fm',
    t.inbox.entries('fm', ['queued']).map((e) => e.id),
  );
  t.turn('fm', { provenance: ['wake'], replies: ['All waiting on CI.'], end: 'open' });
  t.append('fm', 'push', push);
  t.finish('fm');
};

// Every event `fm` logged, through a notifier judging each by the verdict the phone rule gave it.
const replay = async (t: RouterHarness, timing: PushTiming): Promise<void> => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const verdicts = new Map(t.verdicts.map((v, i) => [t.emitted[i], v.verdict]));
  const notifier = await createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    rule: (e) => verdicts.get(e) ?? { kind: 'flat' },
    timing,
  });
  const fm = t.emitted.filter((e) => e.session === 'fm');
  await Promise.all(fm.map((e) => notifier.notify(e).sent));
};

const offered = async (t: RouterHarness): Promise<string[]> => {
  const pushes: ScheduledPush[] = [];
  await replay(t, {
    offer: (p) => {
      pushes.push(p);
      return Promise.resolve();
    },
  });
  return pushes.map((p) => `${p.message.type}: ${p.message.summary}`);
};

test('a flux_push, then the turn ends: exactly one ring', async () => {
  const t = routerHarness();
  silentWake(t, { text: 'CI is down' });
  expect(await offered(t)).toEqual(['push: CI is down']);
});

// ADR 0063 § 8: a silent wake turn's end is the agent's to push, so nothing else rings for it.
test('a push the box did not ring leaves nothing to ring at the turn end', async () => {
  const t = routerHarness();
  silentWake(t, { text: 'CI is down', notPushed: true });
  expect(await offered(t)).toEqual([]);
});

test('in quiet hours the held flux_push is the one that rings when they end', async () => {
  const t = routerHarness();
  t.settings.set({ quietHours: { from: '11:00', to: '13:00' } });
  const noon = new Date(2026, 11, 12, 12, 0).getTime();
  const clock = { now: noon };
  const sent: string[] = [];
  const db = openDatabase(':memory:');
  const schedule = createPushSchedule({
    pending: createPushStore(db).pending,
    settings: t.settings.get,
    send: (message) => {
      sent.push(`${message.type}: ${message.summary}`);
      return Promise.resolve();
    },
    now: () => clock.now,
  });
  silentWake(t, { text: 'CI is down', held: true });
  await replay(t, schedule);
  await schedule.tick();
  expect(sent).toEqual([]);
  clock.now = noon + 61 * 60_000;
  await schedule.tick();
  expect(sent).toEqual(['push: CI is down']);
});
