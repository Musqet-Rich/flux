import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import type { NotifyKind, ScheduledPush } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule } from './routing/phone-verdict.ts';

// ADR 0060 § 1 through the notifier, as ADR 0061 amends it: each push it hands the schedule has a
// class, under its toggle, and the live frame's stamp is still whether it pushed. A "needs you"
// event pushes only when its notify carries `push: true`.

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
  const notifier = await createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !muted.includes(kind),
    ...(rule === undefined ? {} : { rule }),
    answering: () => answering,
    timing: {
      offer: (push) => {
        offered.push(push);
        return Promise.resolve();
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
  return { judge, offered };
};

const notify = (level: string, summary: string, extra: object = {}) =>
  event('notify', { level, summary, ...extra });
const report = 'status: built / needs: a decision on the schema / next: wait';
const quiet = 'status: built / needs: none / next: more';

// ADR 0063 § 2: flux_notify is gone, so a notify an older build logged is never pushed by itself,
// whatever its level or its `push` and `urgent` flags.
test('an older notify is not pushed, flags or not', async () => {
  const { judge } = await setup([], () => ({ kind: 'mute' }));
  expect(judge(notify('blocked', 'prod is down', { urgent: true }))).toBeNull();
  expect(judge(notify('info', 'look', { push: true }))).toBeNull();
  const on = await setup();
  expect(on.judge(notify('blocked', 'stuck', { push: true }))).toBeNull();
  expect(on.judge(notify('done', quiet, { push: true }))).toBeNull();
  expect(on.judge(notify('done', quiet))).toBeNull();
  expect(on.offered).toEqual([]);
});

// ADR 0061 § 2.1: still "needs you" in the feed, no longer pushed by themselves.
test('asks, blocks and reports that need something are not pushed by themselves', async () => {
  const on = await setup();
  expect(on.judge(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }))).toBeNull();
  expect(on.judge(notify('blocked', 'stuck'))).toBeNull();
  expect(on.judge(notify('done', report))).toBeNull();
  expect(on.judge(notify('info', report))).toBeNull();
});

test('an idle after a run is progress under notifyOnIdle', async () => {
  const on = await setup();
  on.judge(event('session.state', { state: 'running' }));
  expect(on.judge(event('session.state', { state: 'idle' }))).toBe('progress');
  const off = await setup(['done', 'idle']);
  off.judge(event('session.state', { state: 'running' }));
  expect(off.judge(event('session.state', { state: 'idle' }))).toBeNull();
});

const verdict =
  (on: readonly ('idle' | 'done')[] | 'always'): PhoneRule =>
  () => ({ kind: 'push', on, message: { type: 'notify', summary: 'escalated' } });

// "Everything has stopped" (`always`) is a notice of the box's own (ADR 0061 § 2.2).
test('a routed push is progress under its triggers; always is a notice under notifyOnAsk', async () => {
  expect((await setup([], verdict(['done']))).judge(notify('done', 'x'))).toBe('progress');
  expect((await setup(['done'], verdict(['done']))).judge(notify('done', 'x'))).toBeNull();
  expect((await setup([], verdict('always'))).judge(notify('done', 'x'))).toBe('needs');
  expect((await setup(['ask'], verdict('always'))).judge(notify('done', 'x'))).toBeNull();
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
  });
  expect((await setup(['done'], plain)).judge(notify('done', quiet))).toBeNull();
  expect((await setup([], plain)).judge(notify('done', quiet))).toBe('progress');
  expect((await setup(['done', 'idle'], plain)).judge(notify('done', quiet))).toBeNull();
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

// A question is "needs you", no longer pushed by itself (ADR 0061 § 2.1): left to the idle's rule.
test('a reply ending on a question is left to the idle; any other reply is progress', async () => {
  expect(await replied('Merged. Deploy it too?')).toBe('progress');
  expect(await replied('Merged.')).toBe('progress');
  expect(await replied('Merged. Deploy it too?', ['idle'])).toBeNull();
  expect(await replied('Merged.', ['done', 'idle'])).toBeNull();
});

// ADR 0063 § 3: a top-level session's flux_push is a "needs you" push the agent chose, under
// notifyOnAsk, whatever the phone rule says; one logged `notPushed` (past its 5 minutes) is not.
test('a flux_push is "needs you" under notifyOnAsk; a notPushed one goes to the feed only', async () => {
  const { judge, offered } = await setup([], () => ({ kind: 'mute' }));
  expect(judge(event('push', { text: 'prod is down' }, 4))).toBe('needs');
  expect(offered[0]).toEqual({
    session: 's1',
    seq: 4,
    cls: 'needs',
    message: { session: 's1', type: 'push', summary: 'prod is down' },
    chosen: true,
  });
  expect(judge(event('push', { text: 'again', notPushed: true }, 5))).toBeNull();
  const off = await setup(['ask']);
  expect(off.judge(event('push', { text: 'prod is down' }))).toBeNull();
});
