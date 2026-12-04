import { expect, test } from 'vitest';

import { treeAction } from './tree-action.ts';

test.each([
  ['held', 'captain', 'release'],
  ['held', 'marshal', 'release'],
  ['paused', 'flat', 'release'],
  ['paused-since-restart', 'marshal', 'resume-all'],
  ['paused-since-restart', 'general', 'resume-all'],
  // Only managers take deliveries, so only their rows offer to resume them.
  ['paused-since-restart', 'captain', null],
  ['needs-you', 'general', null],
  ['running', 'flat', null],
] as const)('a %s chip on a %s row offers %s', (chip, role, action) => {
  expect(treeAction.of(chip, role)).toBe(action);
});

test('labels each action as the row shows it', () => {
  expect([treeAction.label('release'), treeAction.label('resume-all')]).toEqual([
    'Release',
    'Resume all',
  ]);
});
