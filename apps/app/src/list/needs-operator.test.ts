import { expect, test } from 'vitest';

import { madeState } from '../../test/made-row.ts';
import { needsOperator } from './needs-operator.ts';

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
  const row = { state: madeState({ run: 'needs_you', why }), reportNeeds };
  expect([needsOperator(row, true), needsOperator(row, false)]).toEqual([inTeam, alone]);
});

test.each(['working', 'finished', 'waiting_for_account'] as const)(
  'one that is %s needs nobody, whatever its report says',
  (run) => {
    const row = { state: madeState({ run, why: 'sign_in' }), reportNeeds: 'operator' };
    expect([needsOperator(row, true), needsOperator(row, false)]).toEqual([false, false]);
  },
);
