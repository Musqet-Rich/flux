import type { FluxEvent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { createCompactQueue } from './create-compact-queue.ts';
import { createSessionWaits } from './create-session-waits.ts';

const noop = (): void => {};

// Lets a run's promise settle.
const settle = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

// ADR 0056's kept `/compact`: tried on the session's state changes, on `settled` and on a timer,
// the latest kept replacing the one before, dropped once it runs, on an archive or on a refusal
// other than busy.

const state = (session: string, value: 'idle' | 'running'): FluxEvent => ({
  seq: 1,
  ts: '2026-12-05T10:00:00.000Z',
  session,
  type: 'session.state',
  payload: { state: value },
});

const text = (session: string): FluxEvent => ({
  seq: 2,
  ts: '2026-12-05T10:00:00.000Z',
  session,
  type: 'msg.assistant',
  payload: { text: 'hi' },
});

const setup = () => {
  const waits = createSessionWaits();
  const ticks: (() => void)[] = [];
  const cancelled: number[] = [];
  const queue = createCompactQueue({
    waits,
    schedule: (run) => {
      ticks.push(run);
      const at = ticks.length - 1;
      return {
        cancel: () => {
          cancelled.push(at);
        },
      };
    },
  });
  return { waits, ticks, cancelled, queue, settle };
};

// A run answering from a list: busy (false) until it says sent (true).
const scripted = (answers: boolean[], calls: string[], name: string) => () => {
  calls.push(name);
  return Promise.resolve(answers.shift() ?? true);
};

test('a kept /compact runs at the next state change it is not busy for, then is gone', async () => {
  const t = setup();
  const calls: string[] = [];
  t.queue.queue('s1', scripted([false, true], calls, 'a'));
  t.waits.observe(text('s1'));
  t.waits.observe(state('s2', 'idle'));
  await t.settle();
  expect(calls).toEqual([]);
  t.waits.observe(state('s1', 'running'));
  await t.settle();
  expect([calls, t.queue.pending('s1')]).toEqual([['a'], true]);
  t.waits.observe(state('s1', 'idle'));
  await t.settle();
  expect([calls, t.queue.pending('s1'), t.cancelled]).toEqual([['a', 'a'], false, [0]]);
  t.waits.observe(state('s1', 'idle'));
  await t.settle();
  expect(calls).toEqual(['a', 'a']);
});

test('the latest /compact replaces the one kept; the timer and a settle try it too', async () => {
  const t = setup();
  const calls: string[] = [];
  t.queue.queue('s1', scripted([false], calls, 'a'));
  t.queue.queue('s1', scripted([false, true], calls, 'b'));
  expect(t.ticks).toHaveLength(1);
  t.ticks[0]?.();
  await t.settle();
  t.waits.settled('s1');
  await t.settle();
  expect([calls, t.queue.pending('s1')]).toEqual([['b', 'b'], false]);
});

test('a wake while a try runs tries once more if it ends busy', async () => {
  const t = setup();
  const calls: string[] = [];
  t.queue.queue('s1', scripted([false, true], calls, 'a'));
  t.waits.observe(state('s1', 'idle'));
  t.waits.observe(state('s1', 'idle'));
  t.waits.observe(state('s1', 'idle'));
  await t.settle();
  await t.settle();
  expect([calls, t.queue.pending('s1')]).toEqual([['a', 'a'], false]);
});

test('an archive drops it, and a quiet event (an archive under way) tries nothing', async () => {
  const t = setup();
  const calls: string[] = [];
  t.queue.queue('s1', scripted([], calls, 'a'));
  t.waits.archiving('s1');
  t.waits.observe(state('s1', 'idle'));
  t.waits.archived('s1');
  t.ticks[0]?.();
  await t.settle();
  expect([calls, t.queue.pending('s1'), t.cancelled]).toEqual([[], false, [0]]);
});

test('a refusal other than busy drops it and is logged; drop() lets it go unrun', async () => {
  const t = setup();
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  t.queue.queue('s1', () => Promise.reject(new Error('session s1 is down')));
  t.waits.observe(state('s1', 'idle'));
  await t.settle();
  expect(t.queue.pending('s1')).toBe(false);
  expect(logged).toHaveBeenCalledWith(
    'flux daemon: a queued /compact for s1 was dropped: Error: session s1 is down',
  );
  const calls: string[] = [];
  t.queue.queue('s2', scripted([], calls, 'a'));
  t.queue.drop('s2');
  t.queue.drop('s3');
  t.ticks[1]?.();
  await t.settle();
  expect([calls, t.queue.pending('s2')]).toEqual([[], false]);
});

test('a try still running when it is dropped is not tried again', async () => {
  const t = setup();
  const calls: string[] = [];
  let answer: (sent: boolean) => void = noop;
  t.queue.queue('s1', () => {
    calls.push('a');
    return new Promise<boolean>((resolve) => {
      answer = resolve;
    });
  });
  t.waits.observe(state('s1', 'idle'));
  t.waits.observe(state('s1', 'idle'));
  t.queue.drop('s1');
  answer(false);
  await t.settle();
  expect(calls).toEqual(['a']);
});

test('by default it is tried on a real timer', async () => {
  vi.useFakeTimers();
  try {
    const waits = createSessionWaits();
    const queue = createCompactQueue({ waits });
    const calls: string[] = [];
    queue.queue('s1', scripted([true], calls, 'a'));
    await vi.advanceTimersByTimeAsync(15_000);
    expect([calls, queue.pending('s1')]).toEqual([['a'], false]);
  } finally {
    vi.useRealTimers();
  }
});

test("the daemon's stop drops every kept one, cancels its timers and keeps no later one", async () => {
  const t = setup();
  const calls: string[] = [];
  t.queue.queue('s1', scripted([false], calls, 'a'));
  t.queue.queue('s2', scripted([false], calls, 'b'));
  t.queue.stop();
  t.queue.queue('s3', scripted([false], calls, 'c'));
  t.waits.observe(state('s1', 'idle'));
  t.waits.observe(state('s3', 'idle'));
  await t.settle();
  const pending = ['s1', 's2', 's3'].map((s) => t.queue.pending(s));
  expect([calls, pending, t.cancelled]).toEqual([[], [false, false, false], [0, 1]]);
});

test('a /compact that replaced one still running is kept when the older one is sent', async () => {
  const t = setup();
  const calls: string[] = [];
  let answer: (sent: boolean) => void = noop;
  t.queue.queue('s1', () => {
    calls.push('a');
    return new Promise<boolean>((resolve) => {
      answer = resolve;
    });
  });
  t.waits.observe(state('s1', 'idle'));
  t.queue.queue('s1', scripted([true], calls, 'b'));
  t.waits.observe(state('s1', 'idle'));
  answer(true);
  await t.settle();
  expect([calls, t.queue.pending('s1')]).toEqual([['a', 'b'], false]);
});

test('a /compact that replaced one still running is kept when the older one fails', async () => {
  const t = setup();
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const calls: string[] = [];
  let fail: (error: Error) => void = noop;
  t.queue.queue('s1', () => {
    calls.push('a');
    return new Promise<boolean>((_resolve, reject) => {
      fail = reject;
    });
  });
  t.waits.observe(state('s1', 'idle'));
  t.queue.queue('s1', scripted([true], calls, 'b'));
  fail(new TypeError('session s1 restarted'));
  await t.settle();
  expect([calls, t.queue.pending('s1')]).toEqual([['a', 'b'], false]);
  expect(logged).toHaveBeenCalledWith(
    'flux daemon: a queued /compact for s1 failed; the one that replaced it is tried: ' +
      'TypeError: session s1 restarted',
  );
});
