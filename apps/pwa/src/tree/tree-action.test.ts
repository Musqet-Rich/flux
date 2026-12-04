import { expect, test } from 'vitest';

import { treeAction } from './tree-action.ts';
import type { TreeRole, TreeRow } from './tree-types.ts';

const row = (chip: string, role: TreeRole, attention?: string): TreeRow => ({
  session: {
    session: 's1',
    title: 's1',
    repo: '/r',
    branch: 'b',
    harness: 'claude',
    state: 'idle',
    lastSeq: 0,
    updatedAt: 't',
    ...(attention === undefined ? {} : { attention }),
  },
  role,
  depth: 0,
  chip,
  status: null,
  unread: 0,
  branch: null,
});

test.each([
  ['held', 'captain', undefined, 'release'],
  ['held', 'marshal', 'held', 'release'],
  ['paused', 'flat', 'paused', 'release'],
  ['paused_since_restart', 'marshal', 'paused_since_restart', 'resume-all'],
  ['paused_since_restart', 'general', 'paused_since_restart', 'resume-all'],
  // Only the box's snake_case counts.
  ['paused-since-restart', 'marshal', 'paused-since-restart', null],
  // Only managers take deliveries, so only their rows offer to resume them.
  ['paused_since_restart', 'captain', 'paused_since_restart', null],
  ['needs_you', 'general', 'needs_you', null],
  ['running', 'flat', undefined, null],
] as const)(
  'a %s chip on a %s row with attention %s offers %s',
  (chip, role, attention, action) => {
    expect(treeAction.of(row(chip, role, attention))).toBe(action);
  },
);

test('labels each action as the row shows it', () => {
  expect([treeAction.label('release'), treeAction.label('resume-all')]).toEqual([
    'Release',
    'Resume all',
  ]);
});
