import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { treeHint } from './tree-hint.ts';

// An Unassigned row's hint (ADR 0042 §§ 1, 15): the box's "was under X" first, then this device's
// "not adopted by X", none under a parent; X by title, or by id once it is gone.

const s = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: 't',
  ...extra,
});

const sessions = [s('g', { archived: true, chain: true }), s('p', { manager: true })];

test.each([
  ['nothing to say', s('c'), {}, null],
  ['was under, by title', s('c', { wasUnder: 'g' }), { c: 'p' }, 'was under T g'],
  ['was under, gone', s('c', { wasUnder: 'x' }), {}, 'was under x'],
  ['not adopted', s('c'), { c: 'p' }, 'not adopted by T p'],
  ['placed again', s('c', { parent: 'p', wasUnder: 'g' }), { c: 'p' }, null],
])('%s', (_, session, left: Record<string, string>, expected) => {
  expect(treeHint(sessions, left, session)).toBe(expected);
});
