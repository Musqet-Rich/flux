import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import type { NotifyKind, ScheduledPush } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule } from './routing/phone-verdict.ts';

// ADR 0060 § 1 through the notifier: each push it hands the schedule has a class, under its
// toggle, and the live frame's stamp is still whether it pushed.

const event = (type: FluxEvent['type'], payload: unknown, seq = 1): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const setup = async (muted: NotifyKind[] = [], rule?: PhoneRule, answering = false) => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const offered: ScheduledPush[] = [];
  const cancelled: string[] = [];
  const clock = { now: 0 };
  const notifier = await createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !muted.includes(kind),
    ...(rule === undefined ? {} : { rule }),
    answering: () => answering,
    now: () => clock.now,
    timing: {
      offer: (push) => {
        offered.push(push);
        return Promise.resolve();
      },
      cancel: (session) => {
        cancelled.push(session);
      },
    },
  });
  // The class each event was offered as, or null when it was not pushed and not stamped.
  const judge = (e: FluxEvent) => {
    const before = offered.length;
    const { alert } = notifier.notify(e);
    const push = offered[before];
    expect(alert).toBe(push !== undefined);
    return push?.cls ?? null;
  };
  return { judge, offered, cancelled, clock };
};

const notify = (level: string, summary: string, extra: object = {}) =>
  event('notify', { level, summary, ...extra });
const report = 'status: built / needs: a decision on the schema / next: wait';
const quiet = 'status: built / needs: none / next: more';

test('an urgent blocked is urgent whatever the toggles or the phone rule say', async () => {
  const { judge, offered } = await setup(['ask', 'done', 'idle'], () => ({ kind: 'mute' }));
  const urgent = { level: 'blocked', summary: 'prod is down', urgent: true };
  expect(judge(event('notify', urgent, 7))).toBe('urgent');
  expect(offered[0]).toEqual({
    session: 's1',
    seq: 7,
    cls: 'urgent',
    message: { session: 's1', type: 'notify', summary: 'prod is down' },
  });
});

test('urgent counts only when exactly true; a plain blocked is "needs you"', async () => {
  const { judge } = await setup();
  expect(judge(notify('blocked', 'stuck', { urgent: false }))).toBe('needs');
  // A truthy value that is not `true`, as a writer past the protocol guard could log.
  expect(judge(notify('blocked', 'stuck', { urgent: 'yes' }))).toBe('needs');
  expect(judge(notify('blocked', 'stuck'))).toBe('needs');
  // On another level the flag means nothing.
  expect(judge(notify('done', 'shipped', { urgent: true }))).toBe('progress');
});

const minute = 60_000;
const ringing = (seq: number) =>
  event('notify', { level: 'blocked', summary: 'prod is down', urgent: true }, seq);

test('a second urgent within 10 minutes is judged as a plain blocked: "needs you" when flat', async () => {
  const { judge, clock } = await setup();
  expect(judge(ringing(1))).toBe('urgent');
  clock.now = 10 * minute - 1;
  expect(judge(ringing(2))).toBe('needs');
  clock.now = 10 * minute;
  expect(judge(ringing(3))).toBe('urgent');
  const off = await setup(['ask']);
  expect(off.judge(ringing(1))).toBe('urgent');
  expect(off.judge(ringing(2))).toBeNull();
});

test("a routed child's second urgent within 10 minutes is muted like its plain blocked", async () => {
  const { judge, clock } = await setup([], () => ({ kind: 'mute' }));
  expect(judge(ringing(1))).toBe('urgent');
  clock.now = 9 * minute;
  expect(judge(ringing(2))).toBeNull();
  expect(judge(notify('blocked', 'stuck'))).toBeNull();
});

test('the urgent limit is per session', async () => {
  const { judge } = await setup();
  expect(judge(ringing(1))).toBe('urgent');
  expect(judge({ ...ringing(2), session: 's2' })).toBe('urgent');
});

test('asks, blocks and reports that need something are "needs you", under notifyOnAsk', async () => {
  const on = await setup(['done', 'idle']);
  expect(on.judge(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }))).toBe('needs');
  expect(on.judge(notify('done', report))).toBe('needs');
  expect(on.judge(notify('info', report))).toBe('needs');
  const off = await setup(['ask']);
  expect(off.judge(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }))).toBeNull();
  expect(off.judge(notify('blocked', 'stuck'))).toBeNull();
  expect(off.judge(notify('done', report))).toBeNull();
});

test('a done with no needs and an idle are progress under their toggles; an info never pushes', async () => {
  const on = await setup();
  expect(on.judge(notify('done', quiet))).toBe('progress');
  expect(on.judge(notify('done', 'plain'))).toBe('progress');
  expect(on.judge(notify('info', quiet))).toBeNull();
  expect(on.judge(notify('info', 'plain'))).toBeNull();
  on.judge(event('session.state', { state: 'running' }));
  expect(on.judge(event('session.state', { state: 'idle' }))).toBe('progress');
  const off = await setup(['done', 'idle']);
  expect(off.judge(notify('done', quiet))).toBeNull();
  off.judge(event('session.state', { state: 'running' }));
  expect(off.judge(event('session.state', { state: 'idle' }))).toBeNull();
});

const verdict =
  (on: readonly ('ask' | 'idle' | 'done')[] | 'always'): PhoneRule =>
  () => ({ kind: 'push', on, message: { type: 'notify', summary: 'escalated' } });

test('a routed push is "needs you" under notifyOnAsk, unless it stands only for an idle', async () => {
  expect((await setup([], verdict(['done']))).judge(notify('done', 'x'))).toBe('needs');
  expect((await setup(['ask'], verdict(['done']))).judge(notify('done', 'x'))).toBeNull();
  expect((await setup(['ask'], verdict('always'))).judge(notify('done', 'x'))).toBe('needs');
  expect((await setup([], verdict(['idle']))).judge(notify('done', 'x'))).toBe('progress');
  expect((await setup(['idle'], verdict(['idle']))).judge(notify('done', 'x'))).toBeNull();
});

// A plain report the phone rule pushes (a top manager's `done` with no `needs:`) is progress:
// the feed only, unless the operator turns `notifyOnDone` on.
test('a routed plain report is progress under notifyOnDone, never "needs you"', async () => {
  const plain: PhoneRule = () => ({
    kind: 'push',
    on: ['done'],
    message: { type: 'notify', summary: quiet },
    progress: true,
  });
  expect((await setup(['done'], plain)).judge(notify('done', quiet))).toBeNull();
  expect((await setup([], plain)).judge(notify('done', quiet))).toBe('progress');
  expect((await setup(['done', 'idle'], plain)).judge(notify('done', quiet))).toBeNull();
});

test('an answered ask cancels the session’s waiting pushes', async () => {
  const { judge, cancelled } = await setup();
  expect(judge(event('ask.answered', { askId: 'a', answer: 'yes' }))).toBeNull();
  expect(cancelled).toEqual(['s1']);
});

// An operator turn ending on this reply (ADR 0049): the class its idle push is offered as.
const replied = async (text: string, muted: NotifyKind[] = []) => {
  const { judge } = await setup(muted, undefined, true);
  judge(event('session.state', { state: 'running' }));
  judge(event('turn.started', { provenance: ['operator'] }));
  judge(event('msg.assistant', { text }));
  judge(event('turn.ended', {}));
  return judge(event('session.state', { state: 'idle' }));
};

test('a reply ending on a question is "needs you"; any other reply is progress', async () => {
  expect(await replied('Merged. Deploy it too?')).toBe('needs');
  expect(await replied('Merged.')).toBe('progress');
  // With asks off the question is left to the idle's own rule.
  expect(await replied('Merged. Deploy it too?', ['ask'])).toBe('progress');
  expect(await replied('Merged. Deploy it too?', ['ask', 'idle'])).toBeNull();
});
