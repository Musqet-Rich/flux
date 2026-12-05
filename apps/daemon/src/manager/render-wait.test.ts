import { expect, test } from 'vitest';

import { renderWait } from './render-wait.ts';

// What `flux_session_wait` prints (ADR 0046 § 1): the end, then the state, pending writes, open
// asks and last report, each only when there is one.

const now = Date.parse('2026-12-05T12:00:00Z');

const base = {
  target: 's2',
  waitedMs: 0,
  state: 'running' as const,
  archived: false,
  pending: [] as string[],
  asks: [],
  report: null,
  now,
};

test('a cancelled wait, an archived target and a report over an hour old', () => {
  const report = {
    kind: 'blocked',
    summary: 'needs a key',
    seq: 4,
    at: '2026-12-05T10:50:00Z',
  } as const;
  const shown = { ...base, outcome: 'cancelled', until: 'done', archived: true, report } as const;
  expect(renderWait({ ...shown, state: 'idle' })).toBe(
    'cancelled while waiting for done\nstate: idle (archived)\nlast: blocked 1h10m ago: needs a key',
  );
});

test('a question no longer open reads as settled; every pending write gets its line', () => {
  const report = {
    kind: 'question',
    summary: 'Which db?',
    seq: 4,
    at: '2026-12-05T11:57:00Z',
  } as const;
  const pending = [
    'held while it compacts: message 9 from operator',
    'waiting for a turn: message 11 from manager m1',
  ];
  const shown = { ...base, outcome: 'timeout', until: 'idle', waitedMs: 60_000 } as const;
  expect(renderWait({ ...shown, pending, report })).toBe(
    [
      'timed out after 1m waiting for idle',
      'state: running',
      'pending: held while it compacts: message 9 from operator',
      'pending: waiting for a turn: message 11 from manager m1',
      'last: question (settled) 3m ago: Which db?',
    ].join('\n'),
  );
});
