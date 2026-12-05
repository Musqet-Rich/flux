import { afterEach, expect, test, vi } from 'vitest';

import { sessionWaitRig } from '../../test/session-wait-rig.ts';

// `flux_session_wait` (ADR 0046 § 1) through the real control handler: each `until` met by the
// event that meets it, each early return, the wait that returns at once, the timeout, the cancel
// and the writes that keep an `idle` wait waiting. `kid` starts running.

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

test('a wait met by the time its deadline comes says met, not timed out', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const rig = setup();
  const waiting = wait(rig, 'idle', { timeoutMs: 60_000 });
  // Idle in the store with nothing said: only the deadline's look sees it.
  rig.sessions.setState('kid', 'idle');
  await vi.advanceTimersByTimeAsync(60_000);
  expect((await waiting.answer).outcome).toBe('met');
});

test('a wait times out after ten minutes by default, saying the state it left', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const rig = setup();
  const waiting = wait(rig, 'idle');
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
  expect(waiting.settled()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await waiting.answer).toEqual({
    outcome: 'timeout',
    text: 'timed out after 10m waiting for idle\nstate: running',
  });
  expect(rig.watching.count).toBe(0);
});

test.each([
  [30_000, 30_000],
  [5 * 60_000, 5 * 60_000],
  [2 * 60 * 60_000, 60 * 60_000],
])('a timeout of %ims waits %ims', async (timeoutMs, waited) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const rig = setup();
  const waiting = wait(rig, 'done', { timeoutMs });
  await vi.advanceTimersByTimeAsync(waited - 1);
  expect(waiting.settled()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect((await waiting.answer).outcome).toBe('timeout');
});

test('a cancelled wait ends at once, leaving no timer and no listener', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const rig = setup();
  const cancel = new AbortController();
  const waiting = wait(rig, 'idle', { signal: cancel.signal });
  expect(rig.watching.count).toBe(1);
  cancel.abort();
  expect((await waiting.answer).outcome).toBe('cancelled');
  expect(vi.getTimerCount()).toBe(0);
  expect(rig.watching.count).toBe(0);
});

test('a plain manager waits on any session; a non-manager may not wait', async () => {
  const rig = setup();
  await expect(wait(rig, 'idle', { session: 'kid' }).answer).rejects.toThrow('is not a manager');
  await expect(
    rig.handle({ type: 'session.wait', session: 'mgr', target: 'mgr', until: 'idle' }),
  ).rejects.toThrow('cannot target its own session');
});

test('a look that throws once the wait has begun ends it with the error, not the daemon', async () => {
  const rig = setup();
  const waiting = wait(rig, 'idle');
  const broken = {
    source: 'operator',
    get seq(): number {
      throw new Error('the row is gone');
    },
  };
  rig.queued.set('kid', [broken]);
  rig.state('kid', 'idle');
  await expect(waiting.answer).rejects.toThrow('the row is gone');
  expect(rig.watching.count).toBe(0);
});
