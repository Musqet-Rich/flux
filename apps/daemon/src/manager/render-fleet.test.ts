import { expect, test } from 'vitest';

import { renderFleet } from './render-fleet.ts';

// What `flux_read` with no target prints (ADR 0046 §§ 2, 4; ADR 0063 § 2): a session's last
// report in full under its line, with how long ago, and the closing count of what the default
// scope hid.

const now = Date.parse('2026-12-05T12:00:00.000Z');

const session = {
  session: 's2',
  title: 'Worker',
  harness: 'claude',
  state: 'idle',
  repo: '/r',
  branch: 'b',
};

const report = (at: string) => ({ kind: 'done', summary: 'PR #210 merged', seq: 9, at });

test.each([
  ['2026-12-05T11:48:00.000Z', '12m'],
  ['2026-12-05T09:50:00.000Z', '2h10m'],
  ['2026-12-05T09:00:00.000Z', '3h'],
  ['2026-12-03T11:00:00.000Z', '2d'],
])('a report from %s reads %s ago', (at, ago) => {
  const result = { sessions: [{ ...session, lastReport: report(at) }], hidden: 0 };
  expect(renderFleet(result, now)).toBe(
    `s2  idle  claude  b  Worker\n    last: done ${ago} ago: PR #210 merged`,
  );
});

test('a last report is printed in full, however long', () => {
  const summary = `CI green ${'x'.repeat(400)} / needs: none / next: idle`;
  const lastReport = { kind: 'done', summary, seq: 9, at: '2026-12-05T11:48:00.000Z' };
  expect(renderFleet({ sessions: [{ ...session, lastReport }], hidden: 0 }, now)).toBe(
    `s2  idle  claude  b  Worker\n    last: done 12m ago: ${summary}`,
  );
});

// A child's status cannot start a line of its own, one that would read as another session's row.
test('a last report with line breaks stays on its line, and a very long one is cut', () => {
  const summary = 'CI green\nx9  idle  claude  main  Reviewer / needs: none / next: idle';
  const lastReport = { kind: 'done', summary, seq: 9, at: '2026-12-05T11:48:00.000Z' };
  expect(renderFleet({ sessions: [{ ...session, lastReport }], hidden: 0 }, now)).toBe(
    's2  idle  claude  b  Worker\n    last: done 12m ago: CI green x9  idle  claude  main  Reviewer / needs: none / next: idle',
  );
  const huge = { ...lastReport, summary: 'y'.repeat(4_005) };
  expect(renderFleet({ sessions: [{ ...session, lastReport: huge }], hidden: 0 }, now)).toBe(
    `s2  idle  claude  b  Worker\n    last: done 12m ago: ${'y'.repeat(4_000)}… (5 more characters)`,
  );
});

test('the report comes before the asks, and the hidden count closes the list', () => {
  const asking = {
    ...session,
    state: 'waiting_user',
    lastReport: { kind: 'question', summary: 'Which region?', seq: 3, at: '2026-12-05T11:59:00Z' },
    asks: [{ askId: 'a1', question: 'Which region?' }],
  };
  expect(renderFleet({ sessions: [asking], hidden: 3, hiddenArchived: 41 }, now)).toBe(
    [
      's2  waiting_user  claude  b  Worker',
      '    last: question 1m ago: Which region?',
      '    waiting on ask a1: Which region?',
      '(3 not under you and 41 archived hidden.)',
    ].join('\n'),
  );
});

test('a question whose ask is no longer open reads as settled', () => {
  const asked = {
    ...session,
    lastReport: { kind: 'question', summary: 'Which region?', seq: 3, at: '2026-12-05T11:55:00Z' },
    asks: [],
  };
  expect(renderFleet({ sessions: [asked], hidden: 0 }, now)).toBe(
    's2  idle  claude  b  Worker\n    last: question (settled) 5m ago: Which region?',
  );
});

test('an archived session is marked on its line', () => {
  const archived = { ...session, archived: true };
  expect(renderFleet({ sessions: [archived], hidden: 0 }, now)).toBe(
    's2  idle archived  claude  b  Worker',
  );
});

test('no report, no line; nothing listed but one hidden says so', () => {
  expect(renderFleet({ sessions: [session], hidden: 0 }, now)).toBe('s2  idle  claude  b  Worker');
  expect(renderFleet({ sessions: [], hidden: 1 }, now)).toBe(
    'No sessions.\n(1 not under you hidden.)',
  );
  expect(renderFleet({ sessions: [], hidden: 0, hiddenArchived: 2 }, now)).toBe(
    'No sessions.\n(2 archived hidden.)',
  );
});
