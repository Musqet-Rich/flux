import { expect, test } from 'vitest';

import type { Reach, RepeatInput } from './report-repeat.ts';
import { reportRepeat } from './report-repeat.ts';

test.each<[Reach, boolean]>([
  [{ source: 'operator', inScope: false, target: 'session' }, true],
  [{ source: 'operator', inScope: false, target: 'descendant' }, true],
  [{ source: 'manager', inScope: true, target: 'session' }, true],
  [{ source: 'manager', inScope: false, target: 'session' }, false],
  [{ source: 'manager', inScope: true, target: 'descendant' }, false],
  [{ source: 'self', inScope: true, target: 'session' }, false],
  [{ source: 'wake', inScope: true, target: 'session' }, false],
])('%j clears a pending question: %s', (reach, clears) => {
  expect(reportRepeat.clears(reach)).toBe(clears);
});

test.each([
  [null, null, false],
  [10, null, true],
  [10, 5, true],
  [10, 12, false],
] as const)('raised at %s, cleared at %s: pending %s', (raisedAt, clearedAt, pending) => {
  expect(reportRepeat.pending({ raisedAt, clearedAt })).toBe(pending);
});

const base: RepeatInput = {
  question: 'needs',
  chainManager: true,
  raisedAt: 10,
  clearedAt: null,
  wakeCarriedNewQuestion: false,
};

test.each<[string, Partial<RepeatInput>, boolean, boolean]>([
  ['a manager restating its needs', {}, true, false],
  ['a manager restating its blocked', { question: 'blocked' }, true, false],
  ['a manager restating a trailing question', { question: 'trailing' }, true, false],
  ['a manager asking once cleared', { clearedAt: 11 }, false, true],
  ['a manager asking for the first time', { raisedAt: null }, false, true],
  ['a manager whose wake brought a new question', { wakeCarriedNewQuestion: true }, false, true],
  ['a captain restating its needs', { chainManager: false }, true, false],
  // A captain's blocked keeps its own wake, and counts as new from below only once reached.
  ['a captain restating its blocked', { chainManager: false, question: 'blocked' }, false, false],
  [
    'a captain blocked again after a send',
    { chainManager: false, question: 'blocked', clearedAt: 11 },
    false,
    true,
  ],
])('%s: repeat %s, new from below %s', (_, over, repeat, newFromBelow) => {
  expect(reportRepeat.judge({ ...base, ...over })).toEqual({ repeat, newFromBelow });
});
