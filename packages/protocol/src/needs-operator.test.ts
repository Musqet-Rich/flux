import { expect, test } from 'vitest';

import type { SessionState } from './session-state.ts';
import { needsOperator } from './needs-operator.ts';

const stateOf = (more: Partial<SessionState>): SessionState => ({
  run: 'finished',
  doing: 'none',
  turn: { id: 'turn-1', openedBy: 'message' },
  ...more,
});

// `why`, what its report needs, and then: with a manager, and without one.
test.each([
  ['question', 'manager', false, true],
  ['question', 'operator', true, true],
  ['question', undefined, false, true],
  ['question', 'something_later', false, true],
  ['failed', 'manager', false, true],
  // Three in a row for the same reason.
  ['failed', 'operator', true, true],
  ['cut', undefined, false, true],
  ['worktree_failed', undefined, false, true],
  ['held', undefined, false, true],
  ['away', undefined, false, true],
  ['context_full', undefined, false, true],
  ['service', undefined, false, true],
  ['sign_in', undefined, true, true],
  ['other_account', 'manager', true, true],
  ['no_answer', undefined, true, true],
  ['no_agent', undefined, true, true],
  ['unusable_agent', undefined, true, true],
  ['from_a_later_version', undefined, false, true],
  [undefined, undefined, false, true],
])('needs you for %s with a report for %s', (why, reportNeeds, inTeam, alone) => {
  const row = { state: stateOf({ run: 'needs_you', why }), reportNeeds };
  expect([needsOperator(row, true), needsOperator(row, false)]).toEqual([inTeam, alone]);
});

test.each(['working', 'finished', 'waiting_for_account'] as const)(
  'one that is %s needs nobody, whatever its report says',
  (run) => {
    const row = { state: stateOf({ run, why: 'sign_in' }), reportNeeds: 'operator' };
    expect([needsOperator(row, true), needsOperator(row, false)]).toEqual([false, false]);
  },
);
