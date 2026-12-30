import { expect, test } from 'vitest';

import { mayWake, type Stands } from './may-wake.ts';

const rests: Stands = {
  leads: true,
  state: { run: 'finished', doing: 'none' },
  hasQueue: false,
  isStopped: false,
  keepsFailing: false,
};
const needs = (why: string): Partial<Stands> => ({
  state: { run: 'needs_you', why, doing: 'none' },
});

test.each<[string, Partial<Stands>, boolean]>([
  ['its turn is over', {}, true],
  ['it asked the operator something', needs('question'), true],
  ['its last turn failed', needs('failed'), true],
  ['its last three failed alike', { ...needs('failed'), keepsFailing: true }, false],
  ['it leads nobody any more', { leads: false }, false],
  ['something in its queue goes first', { hasQueue: true }, false],
  ['it was stopped', { isStopped: true }, false],
  ['it is in a turn', { state: { run: 'working', doing: 'turn' } }, false],
  ['it compacts', { state: { run: 'finished', doing: 'compact' } }, false],
  // The look before the turn says whether there is one by now.
  ['it waits for an account', { state: { run: 'waiting_for_account', doing: 'none' } }, true],
  ...['sign_in', 'other_account', 'no_answer', 'no_agent', 'unusable_agent'].map(
    (why): [string, Partial<Stands>, boolean] => [why, needs(why), true],
  ),
  ['it has not begun', { state: undefined }, false],
  ...['cut', 'held', 'away', 'context_full', 'service', 'of a later version'].map(
    (why): [string, Partial<Stands>, boolean] => [why, needs(why), false],
  ),
])('%s', (_, stands, expected) => {
  expect(mayWake({ ...rests, ...stands })).toBe(expected);
});
