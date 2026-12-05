import { afterEach, expect, test, vi } from 'vitest';

import { sessionWaitRig } from '../../test/session-wait-rig.ts';

// `flux_session_wait` (ADR 0046 § 1) through the real control handler, ended by other than what it
// waits for: the deadline, the cancel, a caller it refuses and a look that throws. `kid` starts
// running.

const { setup, wait } = sessionWaitRig;

afterEach(() => {
  vi.useRealTimers();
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
