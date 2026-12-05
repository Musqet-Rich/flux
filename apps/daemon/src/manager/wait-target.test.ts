import { afterEach, expect, test, vi } from 'vitest';

import { sessionWaitRig } from '../../test/session-wait-rig.ts';

// `flux_session_wait` (ADR 0046 § 1) through the real control handler: each `until` met by the
// event that meets it, each early return, the wait that returns at once and the writes that keep
// an `idle` wait waiting. The deadline, the cancel and the refusals are in wait-target-end.test.ts.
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
  const { outcome, text } = await waiting.answer;
  expect(outcome).toBe('met');
  expect(text).toBe('met: kid is idle with nothing pending\nstate: idle');
  expect(rig.watching.count).toBe(0);
});

test('question is met when the session asks, and the result carries the ask', async () => {
  const rig = setup();
  const waiting = wait(rig, 'question');
  void rig.handle({ type: 'ask', session: 'kid', question: 'Which database?', options: ['pg'] });
  const { outcome, text } = await waiting.answer;
  expect(outcome).toBe('met');
  const askId = rig.asks.openFor('kid')[0]?.askId;
  expect(text).toBe(
    [
      'met: kid asked a question',
      'state: waiting_user',
      `waiting on ask ${String(askId)}: Which database? [options: pg]`,
      'last: question 0m ago: Which database?',
    ].join('\n'),
  );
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
    const { outcome, text } = await waiting.answer;
    expect(outcome).toBe('met');
    expect(text).toBe(
      `met: kid reported ${kind}\nstate: running\nlast: ${kind} 0m ago: it is ${kind}`,
    );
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
  const { outcome, text } = await waiting.answer;
  expect(outcome).toBe(other);
  expect(text.split('\n')[0]).toBe(`ended early: kid reported ${other} (you waited for ${until})`);
});

test.each(['idle', 'done', 'blocked'] as const)('a %s wait ends early on an ask', async (until) => {
  const rig = setup();
  const waiting = wait(rig, until);
  void rig.handle({ type: 'ask', session: 'kid', question: 'May I?' });
  const { outcome, text } = await waiting.answer;
  expect(outcome).toBe('asked');
  expect(text.split('\n')[0]).toBe(`ended early: kid asked a question (you waited for ${until})`);
});

test.each(['question', 'done', 'blocked'] as const)(
  'a %s wait ends early when the session goes idle',
  async (until) => {
    const rig = setup();
    const waiting = wait(rig, until);
    rig.state('kid', 'idle');
    const { outcome, text } = await waiting.answer;
    expect(outcome).toBe('idle');
    expect(text.split('\n')[0]).toBe(
      `ended early: kid is idle with nothing pending (you waited for ${until})`,
    );
  },
);

test('a target already idle with nothing pending returns at once, with its last report', async () => {
  const rig = setup();
  await notify(rig, 'done', 'status: PR #210 merged\nneeds: none\nnext: none');
  rig.state('kid', 'idle');
  expect(await wait(rig, 'idle').answer).toEqual({
    outcome: 'met',
    text: 'met: kid is idle with nothing pending\nstate: idle\nlast: done 0m ago: PR #210 merged',
  });
  expect((await wait(rig, 'done').answer).outcome).toBe('idle');
  expect(rig.watching.count).toBe(0);
});

test('an archived or ended target returns at once', async () => {
  const rig = setup();
  rig.state('kid', 'ended');
  const ended = await wait(rig, 'idle').answer;
  expect(ended.text.split('\n')).toEqual([
    'ended early: kid ended (its agent is gone) (you waited for idle)',
    'state: ended',
  ]);
  rig.sessions.setArchived('kid', true);
  const archived = await wait(rig, 'question').answer;
  expect(archived.outcome).toBe('archived');
  expect(archived.text.split('\n')[1]).toBe('state: ended (archived)');
});

test('a wait ends early when the session ends or is archived meanwhile', async () => {
  const rig = setup();
  const ends = wait(rig, 'done');
  rig.state('kid', 'ended');
  expect((await ends.answer).outcome).toBe('ended');
  rig.state('kid', 'running');
  const archived = wait(rig, 'done');
  await rig.handle({ type: 'session.close', session: 'mgr', target: 'kid' });
  expect((await archived.answer).text).toBe(
    'ended early: kid was archived (you waited for done)\nstate: running (archived)',
  );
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

test('a held write is named in the result', async () => {
  const rig = setup();
  const sender = { kind: 'manager', manager: 'mgr' } as const;
  rig.held.hold('kid', { seq: 9, sender, kind: 'write', prompt: 'go', files: [] });
  rig.queued.set('kid', [{ seq: 5, source: 'manager:mgr' }]);
  const waiting = wait(rig, 'question');
  void rig.handle({ type: 'ask', session: 'kid', question: 'Now?' });
  expect((await waiting.answer).text.split('\n').slice(1, 4)).toEqual([
    'state: waiting_user',
    'pending: held while it compacts: message 9 from manager mgr',
    'pending: queued behind the turn: message 5 from manager mgr',
  ]);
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

// A wait re-issued after a daemon restart (wait-again.ts) says when the first began.
const start = Date.parse('2026-12-05T10:00:00Z');

test('a re-issued done wait counts a done report logged since its first start', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const rig = setup();
  const since = start - 60_000;
  await notify(rig, 'done', 'status: shipped');
  const { outcome, text } = await wait(rig, 'done', { since }).answer;
  expect(outcome).toBe('met');
  expect(text).toBe('met: kid reported done\nstate: running\nlast: done 0m ago: status: shipped');
});

test('a re-issued wait counts a done report since its first start though progress followed', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const rig = setup();
  await notify(rig, 'done', 'status: shipped');
  await notify(rig, 'info', 'status: tidying up');
  const { outcome } = await wait(rig, 'done', { since: start }).answer;
  expect(outcome).toBe('met');
});

test('a re-issued wait takes the first of a blocked and a done report since its start', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const rig = setup();
  await notify(rig, 'blocked', 'status: stuck');
  await notify(rig, 'done', 'status: shipped');
  expect((await wait(rig, 'done', { since: start }).answer).outcome).toBe('blocked');
});

test('a done report from before the first start, or a fresh wait, does not count', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const rig = setup();
  await notify(rig, 'done', 'status: shipped');
  vi.setSystemTime(start + 60_000);
  const before = wait(rig, 'done', { since: start + 1 });
  const fresh = wait(rig, 'done');
  await settle();
  expect(before.settled()).toBe(false);
  expect(fresh.settled()).toBe(false);
  rig.state('kid', 'idle');
  expect(await before.answer).toMatchObject({ outcome: 'idle' });
  expect(await fresh.answer).toMatchObject({ outcome: 'idle' });
});
