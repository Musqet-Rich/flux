import { expect, test, vi } from 'vitest';

import type { OpenAsk } from './create-ask-registry.ts';
import { createAskRegistry } from './create-ask-registry.ts';

const open = (askId: string, session = 's1'): OpenAsk => ({ askId, session, question: 'go?' });

test('an answer from a device resolves the ask', async () => {
  const asks = createAskRegistry();
  const waiting = asks.ask(open('a1'), 60_000);
  expect(asks.pending()).toEqual(['a1']);
  expect(asks.answer('a1', 'yes')).toBe(true);
  expect(await waiting).toEqual({ answer: 'yes', by: 'device' });
  expect(asks.pending()).toEqual([]);
  expect(asks.answer('a1', 'again')).toBe(false);
});

test('a timeout resolves the ask with an empty answer', async () => {
  vi.useFakeTimers();
  const asks = createAskRegistry();
  const waiting = asks.ask(open('a2'), 1000);
  vi.advanceTimersByTime(1000);
  expect(await waiting).toEqual({ answer: '', by: 'timeout' });
  vi.useRealTimers();
});

test('abort settles one ask as aborted and says whether it was pending', async () => {
  const asks = createAskRegistry();
  const waiting = asks.ask(open('a4'), 60_000);
  expect(asks.abort('a4')).toBe(true);
  expect(await waiting).toEqual({ answer: '', by: 'aborted' });
  expect(asks.abort('a4')).toBe(false);
  expect(asks.pending()).toEqual([]);
});

test('close settles everything still pending as aborted', async () => {
  const asks = createAskRegistry();
  const a = asks.ask(open('x'), 60_000);
  const b = asks.ask(open('y'), 60_000);
  asks.close();
  expect(await Promise.all([a, b])).toEqual([
    { answer: '', by: 'aborted' },
    { answer: '', by: 'aborted' },
  ]);
  expect(asks.pending()).toEqual([]);
});

test('an aborted signal settles the ask as aborted, and a late answer is refused', async () => {
  const asks = createAskRegistry();
  const controller = new AbortController();
  const waiting = asks.ask(open('a3'), 60_000, controller.signal);
  controller.abort();
  expect(await waiting).toEqual({ answer: '', by: 'aborted' });
  expect(asks.pending()).toEqual([]);
  expect(asks.answer('a3', 'late')).toBe(false);
});

test('a signal aborted before the ask settles it as aborted at once', async () => {
  const asks = createAskRegistry();
  const gone = new AbortController();
  gone.abort();
  expect(await asks.ask(open('a1'), 60_000, gone.signal)).toEqual({ answer: '', by: 'aborted' });
  expect(asks.pending()).toEqual([]);
  expect(asks.answer('a1', 'late')).toBe(false);
});

test('a manager answer resolves the ask as from a device, naming the manager', async () => {
  const asks = createAskRegistry();
  const waiting = asks.ask(open('m1'), 60_000);
  expect(asks.answer('m1', 'ship it', 'mgr')).toBe(true);
  expect(await waiting).toEqual({ answer: 'ship it', by: 'device', manager: 'mgr' });
  // The first answer wins: a device answering after the manager is refused.
  expect(asks.answer('m1', 'too late')).toBe(false);
});

test('lookup and openFor show what is pending, per session, oldest first', async () => {
  const asks = createAskRegistry();
  const first = asks.ask({ ...open('a', 's1'), options: ['yes', 'no'] }, 60_000);
  const other = asks.ask(open('b', 's2'), 60_000);
  const second = asks.ask(open('c', 's1'), 60_000);
  expect(asks.lookup('b')).toEqual({ askId: 'b', session: 's2', question: 'go?' });
  expect(asks.lookup('nope')).toBeUndefined();
  expect(asks.openFor('s1').map((o) => o.askId)).toEqual(['a', 'c']);
  expect(asks.openFor('s1')[0]?.options).toEqual(['yes', 'no']);
  expect(asks.openFor('s3')).toEqual([]);
  asks.answer('a', 'yes');
  expect(asks.openFor('s1').map((o) => o.askId)).toEqual(['c']);
  expect(asks.lookup('a')).toBeUndefined();
  asks.close();
  await Promise.all([first, other, second]);
  expect(asks.openFor('s1')).toEqual([]);
});
