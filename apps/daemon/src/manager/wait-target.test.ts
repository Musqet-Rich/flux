import { afterEach, expect, test, vi } from 'vitest';

import { sessionWaitRig } from '../../test/session-wait-rig.ts';

// The session wait (wait-target.ts, ADR 0046 § 1) over real stores: each `until` met by the
// event that meets it, each early return, the wait that returns at once and the writes that keep
// an `idle` wait waiting. The deadline and the cancel are in wait-target-end.test.ts.
// `kid` starts running.

const { setup, wait, notify, settle } = sessionWaitRig;

afterEach(() => {
  vi.useRealTimers();
});

test('idle is met when the turn ends with nothing pending, and stops listening', async () => {
  const rig = setup();
  const waiting = wait(rig, 'idle');
  await settle();
  expect(waiting.settled()).toBe(false);
  expect(rig.watching.count).toBe(1);
  rig.state('kid', 'idle');
  const { outcome } = await waiting.answer;
  expect(outcome).toBe('met');
  expect(rig.watching.count).toBe(0);
});

test('question is met when the session asks', async () => {
  const rig = setup();
  const waiting = wait(rig, 'question');
  void rig.handle({ type: 'ask', session: 'kid', question: 'Which database?', options: ['pg'] });
  const { outcome } = await waiting.answer;
  expect(outcome).toBe('met');
});

test.each(['done', 'blocked'] as const)(
  '%s is met by that report, not by progress',
  async (kind) => {
    const rig = setup();
    const waiting = wait(rig, kind);
    await notify(rig, 'info', 'halfway');
    await settle();
    expect(waiting.settled()).toBe(false);
    await notify(rig, kind, `status: it is ${kind}\nneeds: none\nnext: none`);
    const { outcome } = await waiting.answer;
    expect(outcome).toBe('met');
  },
);

test('a report logged before the wait began does not meet it', async () => {
  const rig = setup();
  await notify(rig, 'done', 'old news');
  const waiting = wait(rig, 'done');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.state('kid', 'idle');
  expect((await waiting.answer).outcome).toBe('idle');
});

test('a done report followed at once by progress still meets a done wait', async () => {
  const rig = setup();
  const waiting = wait(rig, 'done');
  // Both logged before the wait looks: the done is remembered, though progress is the last report.
  void notify(rig, 'done', 'shipped');
  void notify(rig, 'info', 'tidying up');
  expect((await waiting.answer).outcome).toBe('met');
});

test.each([
  ['done', 'blocked'],
  ['blocked', 'done'],
] as const)('a %s wait ends early on a %s report', async (until, other) => {
  const rig = setup();
  const waiting = wait(rig, until);
  await notify(rig, other, 'the other one');
  const { outcome } = await waiting.answer;
  expect(outcome).toBe(other);
});

test.each(['idle', 'done', 'blocked'] as const)('a %s wait ends early on an ask', async (until) => {
  const rig = setup();
  const waiting = wait(rig, until);
  void rig.handle({ type: 'ask', session: 'kid', question: 'May I?' });
  const { outcome } = await waiting.answer;
  expect(outcome).toBe('asked');
});

test.each(['question', 'done', 'blocked'] as const)(
  'a %s wait ends early when the session goes idle',
  async (until) => {
    const rig = setup();
    const waiting = wait(rig, until);
    rig.state('kid', 'idle');
    const { outcome } = await waiting.answer;
    expect(outcome).toBe('idle');
  },
);

test('a target already idle with nothing pending returns at once', async () => {
  const rig = setup();
  await notify(rig, 'done', 'status: PR #210 merged\nneeds: none\nnext: none');
  rig.state('kid', 'idle');
  expect(await wait(rig, 'idle').answer).toEqual({ outcome: 'met' });
  expect((await wait(rig, 'done').answer).outcome).toBe('idle');
  expect(rig.watching.count).toBe(0);
});

test('an archived or ended target returns at once', async () => {
  const rig = setup();
  rig.state('kid', 'ended');
  expect((await wait(rig, 'idle').answer).outcome).toBe('ended');
  rig.sessions.setArchived('kid', true);
  const archived = await wait(rig, 'question').answer;
  expect(archived.outcome).toBe('archived');
});

test('a wait ends early when the session ends or is archived meanwhile', async () => {
  const rig = setup();
  const ends = wait(rig, 'done');
  rig.state('kid', 'ended');
  expect((await ends.answer).outcome).toBe('ended');
  rig.state('kid', 'running');
  const archived = wait(rig, 'done');
  await rig.handle({ type: 'session.update', session: 'mgr', target: 'kid', archive: true });
  expect((await archived.answer).outcome).toBe('archived');
});

test('a write held while the session compacts keeps an idle wait waiting', async () => {
  const rig = setup();
  rig.state('kid', 'idle');
  const sender = { kind: 'manager', manager: 'mgr' } as const;
  rig.held.hold('kid', { seq: 9, sender, kind: 'write', prompt: 'go', files: [] });
  const waiting = wait(rig, 'idle');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.held.unhold('kid', 9);
  rig.state('kid', 'running');
  rig.state('kid', 'idle');
  expect((await waiting.answer).outcome).toBe('met');
});

test('a send then a wait at once: the wait outlasts the turn the send started', async () => {
  const rig = setup();
  rig.state('kid', 'idle');
  await rig.handle({ type: 'session.send', session: 'mgr', target: 'kid', text: 'go' });
  const waiting = wait(rig, 'idle');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.state('kid', 'idle');
  expect((await waiting.answer).outcome).toBe('met');
});

test('a write still waiting for a turn keeps an idle wait waiting; a turn that takes it ends it', async () => {
  const rig = setup();
  rig.queued.set('kid', [{ seq: 5, source: 'manager:mgr' }]);
  const waiting = wait(rig, 'idle');
  rig.state('kid', 'idle');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.queued.delete('kid');
  rig.state('kid', 'running');
  rig.state('kid', 'idle');
  expect((await waiting.answer).outcome).toBe('met');
});

test('a write the supervisor lets go of without a logged event wakes the wait as it says so', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const rig = setup();
  rig.queued.set('kid', [{ seq: 5, source: 'manager:mgr' }]);
  rig.state('kid', 'idle');
  const waiting = wait(rig, 'idle');
  // The deadline is the only timer.
  expect(vi.getTimerCount()).toBe(1);
  rig.queued.delete('kid');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.waits.settled('kid');
  expect((await waiting.answer).outcome).toBe('met');
  expect(vi.getTimerCount()).toBe(0);
});

test('a done report logged while an archive runs meets the wait once a refused archive ends', async () => {
  const rig = setup();
  const waiting = wait(rig, 'done');
  rig.waits.archiving('kid');
  await notify(rig, 'done', 'shipped');
  rig.state('kid', 'idle');
  await settle();
  expect(waiting.settled()).toBe(false);
  rig.waits.archiveFailed('kid');
  expect((await waiting.answer).outcome).toBe('met');
});
