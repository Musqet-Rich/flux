import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionRecord } from '../create-session-store.ts';
import { sendGate } from './send-gate.ts';

// The send gate (ADR 0042 §§ 4, 7).

const now = Date.UTC(2026, 11, 4, 10);

const manager = (
  over: { down?: boolean; archived?: boolean; chain?: boolean } = {},
): SessionRecord => ({
  session: 'm',
  title: 'm',
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  createdAt: '',
  updatedAt: '',
  worktree: '/w',
  base: 'HEAD',
  agentSessionId: null,
  lastSeq: 0,
  archived: false,
  chain: true,
  ...over,
});

const judge = (record: SessionRecord | null, state: SessionState, unconsumed = false) =>
  sendGate.judge({ record, state, unconsumed, windows: [], now }).open;

test.each([
  ['an idle chain manager', manager(), 'idle', false, true],
  ['an ended one, respawned with resume', manager(), 'ended', false, true],
  ['a running one', manager(), 'running', false, false],
  ['one waiting on an ask', manager(), 'waiting_user', false, false],
  ['one with a write not yet taken', manager(), 'idle', true, false],
  ['a down one', manager({ down: true }), 'ended', false, false],
  ['an archived one', manager({ archived: true }), 'idle', false, false],
  ['a session that is not chain', manager({ chain: false }), 'idle', false, false],
  ['one the store has lost', null, 'idle', false, false],
] as const)('%s: open %s', (_, record, state, unconsumed, open) => {
  expect(judge(record, state, unconsumed)).toBe(open);
});

test('a window at utilisation 1 shuts the gate until the last such window resets', () => {
  const at = (minutes: number): string => new Date(now + minutes * 60_000).toISOString();
  const windows = [
    { name: '5h', utilisation: 1, resetsAt: at(30) },
    { name: '7d', utilisation: 1, resetsAt: at(90) },
    { name: 'opus', utilisation: 0.5, resetsAt: at(200) },
    { name: 'old', utilisation: 1, resetsAt: at(-5) },
  ];
  const verdict = sendGate.judge({
    record: manager(),
    state: 'idle',
    unconsumed: false,
    windows,
    now,
  });
  expect(verdict).toEqual({ open: false, until: now + 90 * 60_000 });
  const past = sendGate.judge({
    record: manager(),
    state: 'idle',
    unconsumed: false,
    windows: windows.slice(3),
    now,
  });
  expect(past).toEqual({ open: true });
});
