import { expect, test, vi } from 'vitest';

import type { Wake } from './create-session-waits.ts';
import { createSessionWaits } from './create-session-waits.ts';

// The waits registry (ADR 0046 § 1): each event reaches only the waits on its own session, an
// archive reaches them as null, a stopped watch hears nothing more, and one failing wake neither
// stops the others nor throws into the event fan-out.

const event = (session: string, seq: number) => ({
  session,
  seq,
  ts: '2026-12-05T12:00:00Z',
  type: 'turn.ended',
  payload: {},
});

test('events reach the waits on their session only, until each stops', () => {
  const waits = createSessionWaits();
  const s1 = vi.fn<Wake>();
  const s2 = vi.fn<Wake>();
  const stop1 = waits.watch('s1', s1);
  waits.watch('s2', s2);
  waits.observe(event('s1', 1));
  waits.archived('s2');
  stop1();
  waits.observe(event('s1', 2));
  expect(s1.mock.calls).toEqual([[event('s1', 1), false]]);
  expect(s2.mock.calls).toEqual([['archived', false]]);
});

test("while an archive runs the session's events arrive quiet; its end wakes in full", () => {
  const waits = createSessionWaits();
  const wake = vi.fn<Wake>();
  waits.watch('s1', wake);
  waits.archiving('s1');
  waits.observe(event('s1', 1));
  waits.settled('s1');
  waits.archiveFailed('s1');
  waits.observe(event('s1', 2));
  expect(wake.mock.calls).toEqual([
    [event('s1', 1), true],
    ['settled', true],
    ['settled', false],
    [event('s1', 2), false],
  ]);
});

test('overlapping archives keep the session quiet until the last has ended', () => {
  const waits = createSessionWaits();
  const wake = vi.fn<Wake>();
  waits.watch('s1', wake);
  waits.archiving('s1');
  waits.archiving('s1');
  waits.archiveFailed('s1');
  waits.observe(event('s1', 1));
  waits.archived('s1');
  waits.observe(event('s1', 2));
  expect(wake.mock.calls).toEqual([
    ['settled', true],
    [event('s1', 1), true],
    ['archived', false],
    [event('s1', 2), false],
  ]);
});

test('a wake that throws is logged and the next one still hears the event', () => {
  const waits = createSessionWaits();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const after = vi.fn<Wake>();
  waits.watch('s1', () => {
    throw new Error('boom');
  });
  waits.watch('s1', after);
  expect(() => {
    waits.observe(event('s1', 1));
  }).not.toThrow();
  expect(after).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith('flux daemon: a session wait failed: Error: boom');
  error.mockRestore();
});
