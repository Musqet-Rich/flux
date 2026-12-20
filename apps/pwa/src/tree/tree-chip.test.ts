import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { treeChip } from './tree-chip.ts';
import type { TreeSession } from './tree-types.ts';

const session = (state: SessionState, extra: Partial<TreeSession> = {}): TreeSession => ({
  session: 's1',
  title: 's1',
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state,
  lastSeq: 0,
  updatedAt: 't',
  ...extra,
});

test.each([
  ['running', {}, 'running'],
  ['idle', {}, 'idle'],
  ['ended', {}, 'idle'],
  // No `attention` from the box: an open ask reached the operator.
  ['waiting_user', {}, 'needs_you'],
  ['running', { down: true }, 'down'],
] as const)('a %s session with %o and no attention is %s', (state, extra, chip) => {
  expect(treeChip.of(session(state, extra))).toBe(chip);
});

test.each([
  // The box says the ask went to the manager: the state alone does not make it "needs you".
  ['waiting_user', { attention: 'with_manager' }, 'with_manager'],
  ['running', { attention: 'held' }, 'held'],
  ['running', { attention: 'paused', down: true }, 'down'],
  ['idle', { attention: 'needs_you', down: true }, 'needs_you'],
  ['running', { attention: 'paused_since_restart' }, 'paused_since_restart'],
  ['idle', { attention: 'crashed' }, 'crashed'],
  ['running', { attention: 'idle' }, 'running'],
  // A PR subscription (ADR 0063 § 7) shows on an idle row; a running one shows its work.
  ['idle', { attention: 'waiting_on_pr', prWait: 268 }, 'waiting_on_pr'],
  ['running', { attention: 'waiting_on_pr' }, 'running'],
  ['idle', { attention: 'waiting_on_pr', down: true }, 'down'],
  // A value the tree doesn't know is shown as itself, over the session's activity.
  ['running', { attention: 'snoozed' }, 'snoozed'],
  ['idle', { attention: 'snoozed', down: true }, 'down'],
  // Only the box's snake_case counts: a kebab spelling is not a known chip, so it is not
  // "needs you" and ranks as an unknown value, below `down`.
  ['idle', { attention: 'needs-you', down: true }, 'down'],
] as const)('a %s session with %o is %s', (state, extra, chip) => {
  expect(treeChip.of(session(state, extra))).toBe(chip);
});

test.each([
  // A box that sends `attention` and sent none for this session: no routing chip applies.
  ['waiting_user', {}, 'idle'],
  ['running', {}, 'running'],
  ['waiting_user', { attention: 'with_manager' }, 'with_manager'],
  ['waiting_user', { attention: 'needs_you' }, 'needs_you'],
] as const)('from an attention-capable box, a %s session with %o is %s', (state, extra, chip) => {
  expect(treeChip.of(session(state, extra), true)).toBe(chip);
});

test('counts chips in precedence order, and says them as one line', () => {
  const counts = treeChip.count(['running', 'idle', 'snoozed', 'running', 'needs_you', 'held']);
  expect(counts).toEqual([
    { chip: 'needs_you', count: 1 },
    { chip: 'held', count: 1 },
    { chip: 'snoozed', count: 1 },
    { chip: 'running', count: 2 },
    { chip: 'idle', count: 1 },
  ]);
  expect(treeChip.summary(counts)).toBe('1 needs you · 1 held · 1 snoozed · 2 running · 1 idle');
  expect(treeChip.summary(treeChip.count([]))).toBe('');
  expect(treeChip.label('with_manager')).toBe('with manager');
  expect(treeChip.label('paused_since_restart')).toBe('paused since restart');
});

test('a PR wait is labelled with its number, and counted below running and above idle', () => {
  expect(treeChip.label('waiting_on_pr', 268)).toBe('waiting on PR #268');
  expect(treeChip.label('waiting_on_pr')).toBe('waiting on PR');
  const counts = treeChip.count(['idle', 'waiting_on_pr', 'running']);
  expect(treeChip.summary(counts)).toBe('1 running · 1 waiting on PR · 1 idle');
});
