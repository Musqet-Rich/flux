import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';

const receiver = async (): Promise<{ p256dh: string; auth: string }> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    p256dh: Buffer.from(raw).toString('base64url'),
    auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
  };
};

const urlOf = (input: string | URL | Request): string => {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
};

const goneOnTwo = (url: string): number => (url.endsWith('/2') ? 410 : 500);

const event = (type: FluxEvent['type'], payload: unknown, session = 's1'): FluxEvent =>
  // The notifier only reads type, session and payload; the envelope is otherwise irrelevant here.
  ({ seq: 1, ts: '2026-01-01T00:00:00Z', session, type, payload });

const setup = async (
  statusFor: (url: string) => number,
  muted: string[] = [],
  rule?: PhoneRule,
) => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const push = createPushStore(db);
  push.put('d1', { endpoint: 'https://push.example/1', keys: await receiver() });
  push.put('d2', { endpoint: 'https://push.example/2', keys: await receiver() });
  const posted: string[] = [];
  const notifier = await createNotifier({
    push,
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !muted.includes(kind),
    ...(rule === undefined ? {} : { rule }),
    fetch: (input) => {
      posted.push(urlOf(input));
      return Promise.resolve(new Response(null, { status: statusFor(urlOf(input)) }));
    },
  });
  return { push, posted, notifier };
};

// ADR 0061: an ask or a plain `blocked` no longer pushes by itself; a notify with `push: true`
// does, on any level.
test('pushes done, push: true notifies and running→idle to every subscription', async () => {
  const { posted, notifier } = await setup(() => 201);
  expect(notifier.vapidPublicKey).toMatch(/^B[\w-]{86}$/u);
  await notifier.notify(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' })).sent;
  await notifier.notify(event('notify', { level: 'blocked', summary: 'stuck' })).sent;
  await notifier.notify(event('notify', { level: 'info', summary: 'progress' })).sent;
  await notifier.notify(event('notify', { level: 'info', summary: 'look', push: true })).sent;
  await notifier.notify(event('notify', { level: 'done', summary: 'finished' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  await notifier.notify(event('msg.user', { text: 'hi' })).sent;
  expect(posted).toHaveLength(6);
});

test('a muted trigger sends nothing while the others still do', async () => {
  const { posted, notifier } = await setup(() => 201, ['idle', 'done']);
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  await notifier.notify(event('notify', { level: 'done', summary: 'finished' })).sent;
  expect(posted).toHaveLength(0);
  await notifier.notify(event('notify', { level: 'done', summary: 'ok', push: true })).sent;
  expect(posted).toHaveLength(2);
});

test('forgets subscriptions the push service reports gone', async () => {
  const { push, posted, notifier } = await setup(goneOnTwo);
  await notifier.notify(event('notify', { level: 'blocked', summary: 'stuck', push: true })).sent;
  expect(posted).toHaveLength(2);
  expect(push.all().map((s) => s.endpoint)).toEqual(['https://push.example/1']);
});

test('a push of its own goes to every subscription as given', async () => {
  const { posted, notifier } = await setup(() => 201);
  await notifier.push({ session: 's1', type: 'held', summary: 'still held after 2 hours' });
  expect(posted).toHaveLength(2);
});

// ADR 0042 § 13: the stamp is the push decision, made at once whether or not any device has
// subscribed.
test('judges each event at once, subscribed or not', async () => {
  const { push, posted, notifier } = await setup(() => 201, ['done']);
  push.remove('https://push.example/1');
  push.remove('https://push.example/2');
  const judged = [
    event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }),
    event('notify', { level: 'blocked', summary: 'stuck', push: true }),
    event('notify', { level: 'done', summary: 'finished' }),
    event('session.state', { state: 'running' }),
    event('session.state', { state: 'idle' }),
    event('msg.user', { text: 'hi' }),
  ].map((e) => notifier.notify(e));
  expect(judged.map((j) => j.alert)).toEqual([false, true, false, false, true, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toEqual([]);
});

// ADR 0042 § 13: with routing on the router's rule overrules the flat one, per event. Since ADR
// 0061 a "needs you" verdict pushes nothing by itself; progress still does, and so does
// "everything has stopped" (`always`), a notice of the box's own, under notifyOnAsk.
const verdicts: Record<string, PhoneVerdict> = {
  ask: { kind: 'mute' },
  notify: { kind: 'push', on: ['ask', 'done'], message: { type: 'notify', summary: 'merge?' } },
  'turn.ended': { kind: 'push', on: 'always', message: { type: 'notify', summary: 'all stopped' } },
  'turn.started': {
    kind: 'push',
    on: ['done'],
    message: { type: 'notify', summary: 'shipped' },
    progress: true,
  },
};

const rule: PhoneRule = (e) => verdicts[e.type] ?? { kind: 'flat' };

test("a phone rule's verdict decides: mute, progress or always under their triggers, else flat", async () => {
  const { posted, notifier } = await setup(() => 201, ['idle'], rule);
  const judged = [
    event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }),
    event('notify', { level: 'blocked', summary: 'merge?' }),
    event('turn.ended', {}),
    event('turn.started', {}),
    event('session.state', { state: 'running' }),
    event('session.state', { state: 'idle' }),
  ].map((e) => notifier.notify(e));
  expect(judged.map((j) => j.alert)).toEqual([false, false, true, true, false, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toHaveLength(4);
  const off = await setup(() => 201, ['done', 'ask'], rule);
  expect(off.notifier.notify(event('turn.started', {})).alert).toBe(false);
  expect(off.notifier.notify(event('turn.ended', {})).alert).toBe(false);
});

const all = (): never => {
  throw new TypeError('store gone');
};

// The notifier never throws into the event path: a settings read that fails leaves the event
// unstamped (create-daemon.ts still broadcasts it), and a push store that fails is only logged.
test('a failure to judge or to send is logged, never thrown', async () => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const push = createPushStore(db);
  const ask = event('notify', { level: 'blocked', summary: 'ship?', push: true });
  const unjudged = await createNotifier({
    push,
    subject: 'mailto:ops@example.com',
    enabled: () => {
      throw new TypeError('settings unreadable');
    },
  });
  const judged = unjudged.notify(ask);
  expect(judged.alert).toBe(false);
  await expect(judged.sent).resolves.toBeUndefined();
  const unsent = await createNotifier({
    push: { ...push, all },
    subject: 'mailto:ops@example.com',
  });
  const stamped = unsent.notify(ask);
  expect(stamped.alert).toBe(true);
  await expect(stamped.sent).resolves.toBeUndefined();
});

// A relay's end pushes in the idle's stead, under the idle's toggle, as progress.
const ended: PhoneVerdict = {
  kind: 'push',
  on: ['idle'],
  message: { type: 'session.state', summary: 'Agent finished' },
};
const relay: PhoneRule = (e) => (e.type === 'turn.ended' ? ended : { kind: 'mute' });

test("a push of the idle's kind goes under notifyOnIdle; the muted idle after it sends none", async () => {
  const { posted, notifier } = await setup(() => 201, [], relay);
  const judged = [
    notifier.notify(event('session.state', { state: 'running' })),
    notifier.notify(event('turn.ended', {})),
    notifier.notify(event('session.state', { state: 'idle' })),
  ];
  expect(judged.map((j) => j.alert)).toEqual([false, true, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toHaveLength(2);
  const off = await setup(() => 201, ['idle'], relay);
  expect(off.notifier.notify(event('turn.ended', {})).alert).toBe(false);
});
