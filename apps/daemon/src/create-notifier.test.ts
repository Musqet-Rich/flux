import type { FluxEvent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { IdleNote } from './context-pushes.ts';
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
  idleNote?: (session: string) => IdleNote | null,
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
    ...(idleNote === undefined ? {} : { idleNote }),
    ...(rule === undefined ? {} : { rule }),
    fetch: (input) => {
      posted.push(urlOf(input));
      return Promise.resolve(new Response(null, { status: statusFor(urlOf(input)) }));
    },
  });
  return { push, posted, notifier };
};

test('pushes asks, done/blocked notifies and running→idle to every subscription', async () => {
  const { posted, notifier } = await setup(() => 201);
  expect(notifier.vapidPublicKey).toMatch(/^B[\w-]{86}$/u);
  await notifier.notify(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' })).sent;
  await notifier.notify(event('notify', { level: 'info', summary: 'progress' })).sent;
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
  await notifier.notify(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' })).sent;
  expect(posted).toHaveLength(2);
});

test('forgets subscriptions the push service reports gone', async () => {
  const { push, posted, notifier } = await setup(goneOnTwo);
  await notifier.notify(event('notify', { level: 'blocked', summary: 'stuck' })).sent;
  expect(posted).toHaveLength(2);
  expect(push.all().map((s) => s.endpoint)).toEqual(['https://push.example/1']);
});

test('a push of its own goes to every subscription as given', async () => {
  const { posted, notifier } = await setup(() => 201);
  await notifier.push({ session: 's1', type: 'context-red', summary: 'Context is 320k tokens' });
  expect(posted).toHaveLength(2);
});

// The note rides on the idle push only, asked once as a turn goes idle.
test('the idle push asks for its note, and nothing else does', async () => {
  const asked: string[] = [];
  const note = (session: string): IdleNote => {
    asked.push(session);
    return { text: 'Context is 320k tokens (red).', force: false };
  };
  const { posted, notifier } = await setup(() => 201, [], note);
  await notifier.notify(event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' })).sent;
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  expect(asked).toEqual(['s1']);
  expect(posted).toHaveLength(4);
});

// With the idle push muted the note is still taken as the turn goes idle, so it cannot ride a
// later turn's idle push once the trigger is back on.
test('a muted idle push still takes its note', async () => {
  const asked: string[] = [];
  const note = (session: string): null => {
    asked.push(session);
    return null;
  };
  const { posted, notifier } = await setup(() => 201, ['idle'], note);
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  expect(asked).toEqual(['s1']);
  expect(posted).toHaveLength(0);
});

// ADR 0042 § 20: a push folded into the idle push (a failed compaction while the operator was in
// the exchange) forces it out even with idle pushes muted, once.
test('a forced note sends the idle push even with idle pushes muted', async () => {
  const note = vi
    .fn<(session: string) => IdleNote | null>()
    .mockReturnValueOnce({ text: 'Compaction failed (the agent crashed).', force: true })
    .mockReturnValue(null);
  const { posted, notifier } = await setup(() => 201, ['idle'], note);
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
  await notifier.notify(event('session.state', { state: 'running' })).sent;
  await notifier.notify(event('session.state', { state: 'idle' })).sent;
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
    event('notify', { level: 'done', summary: 'finished' }),
    event('session.state', { state: 'running' }),
    event('session.state', { state: 'idle' }),
    event('msg.user', { text: 'hi' }),
  ].map((e) => notifier.notify(e));
  expect(judged.map((j) => j.alert)).toEqual([true, false, false, true, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toEqual([]);
});

// ADR 0042 §§ 13, 20: the context frame the tracker marked to ring carries the stamp; no other
// ephemeral does.
test('a ringing context frame carries the alert stamp, and only that one', async () => {
  const { notifier } = await setup(() => 201);
  const red = { type: 'session.context', session: 's1', contextLevel: 'red' } as const;
  expect(notifier.ephemeralFrame({ ...red, ring: true })).toEqual({
    kind: 'ephemeral',
    data: { ...red, ring: true },
    alert: true,
  });
  expect(notifier.ephemeralFrame(red)).toEqual({ kind: 'ephemeral', data: red });
  const typing = { type: 'typing', session: 's1', deviceId: 'd' } as const;
  expect(notifier.ephemeralFrame(typing)).toEqual({ kind: 'ephemeral', data: typing });
});

// ADR 0042 § 13: with routing on the router's rule overrules the flat one, per event.
const verdicts: Record<string, PhoneVerdict> = {
  ask: { kind: 'mute' },
  notify: { kind: 'push', on: ['ask', 'done'], message: { type: 'notify', summary: 'merge?' } },
  'turn.ended': { kind: 'push', on: 'always', message: { type: 'notify', summary: 'all stopped' } },
};

const rule: PhoneRule = (e) => verdicts[e.type] ?? { kind: 'flat' };
const mute = (): PhoneVerdict => ({ kind: 'mute' });

test("a phone rule's verdict decides: mute, push under its triggers or always, else flat", async () => {
  const { posted, notifier } = await setup(() => 201, ['done', 'idle'], undefined, rule);
  const judged = [
    event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' }),
    event('notify', { level: 'blocked', summary: 'merge?' }),
    event('turn.ended', {}),
    event('session.state', { state: 'running' }),
    event('session.state', { state: 'idle' }),
  ].map((e) => notifier.notify(e));
  expect(judged.map((j) => j.alert)).toEqual([false, true, true, false, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toHaveLength(4);
});

// A routed session's muted idle still takes its note, and a forced one still goes, idle pushes off
// or not: it carries a push folded into it (§ 20), not the session's own outcome.
test('a muted idle takes its note, and sends only a forced one', async () => {
  const note = vi
    .fn<(session: string) => IdleNote | null>()
    .mockReturnValueOnce({ text: 'Compaction failed (the agent crashed).', force: true })
    .mockReturnValue({ text: 'Context is 320k tokens (red).', force: false });
  const { posted, notifier } = await setup(() => 201, ['idle'], note, mute);
  const turn = () => [
    notifier.notify(event('session.state', { state: 'running' })),
    notifier.notify(event('session.state', { state: 'idle' })),
  ];
  const judged = [...turn(), ...turn()];
  expect(judged.map((j) => j.alert)).toEqual([false, true, false, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(note).toHaveBeenCalledTimes(2);
  expect(posted).toHaveLength(2);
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
  const ask = event('ask', { askId: 'a', question: 'ship?', timeoutAt: 'x' });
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

// A relay's end pushes in the idle's stead and carries the idle's note, forced or not, so the
// idle after it sends nothing more.
const ended: PhoneVerdict = {
  kind: 'push',
  on: ['idle'],
  message: { type: 'session.state', summary: 'Agent finished' },
};
const relay: PhoneRule = (e) => (e.type === 'turn.ended' ? ended : { kind: 'mute' });

test("a push of the idle's kind carries its note; the idle after it sends none", async () => {
  const note = vi
    .fn<(session: string) => IdleNote | null>()
    .mockReturnValueOnce({ text: 'Compaction failed (the agent crashed).', force: true })
    .mockReturnValue(null);
  const { posted, notifier } = await setup(() => 201, ['idle'], note, relay);
  const judged = [
    notifier.notify(event('session.state', { state: 'running' })),
    notifier.notify(event('turn.ended', {})),
    notifier.notify(event('session.state', { state: 'idle' })),
  ];
  expect(judged.map((j) => j.alert)).toEqual([false, true, false]);
  await Promise.all(judged.map(async (j) => j.sent));
  expect(posted).toHaveLength(2);
});
