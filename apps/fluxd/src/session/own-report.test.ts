import { expect, test } from 'vitest';

import { type Halt, ownReport } from './own-report.ts';

const working = { run: 'working', why: null };
const needs = (why: string): object => ({ run: 'needs_you', why });
const waits = (why: string): object => ({ run: 'waiting_for_account', why });
const halt: Halt = { before: working, after: working, goesOn: false, isStopped: false };
const out = { ended: 'out', isStillOut: false, goesOn: true };

const inShort = (one: Halt): string | undefined => {
  const report = ownReport(one);
  return report && `${report.kind} ${report.code} ${report.needs}`;
};

// Every row of the table in 6-director, 2.
test.each<[string, Partial<Halt> | object, string | undefined]>([
  ['failed', { ended: 'failed', failed: 'some', after: needs('failed') }, 'stopped failed manager'],
  [
    'failed, and something goes on by itself',
    { ended: 'failed', failed: 'some', after: needs('failed'), goesOn: true },
    undefined,
  ],
  [
    'failed, and its message is tried again',
    { ended: 'failed', failed: 'some', after: { run: 'finished', why: null } },
    undefined,
  ],
  [
    'the third in a row',
    { ended: 'failed', failed: 'third', after: needs('failed') },
    'stopped failed_again operator',
  ],
  [
    'the third in a row, and something goes on by itself',
    { ended: 'failed', failed: 'third', after: needs('failed'), goesOn: true },
    'stopped failed_again operator',
  ],
  ['the fourth', { ended: 'failed', failed: 'more', after: needs('failed') }, undefined],
  [
    'one that was sent to it after the third',
    { ended: 'failed', failed: 'again', after: needs('failed') },
    'stopped failed_again operator',
  ],
  [
    'one that was sent to it after the third, and more waits',
    { ended: 'failed', failed: 'again', after: needs('failed'), goesOn: true },
    undefined,
  ],
  [
    'finished only to close what a failed one left',
    { ended: 'finished', failed: 'some', after: needs('failed') },
    'stopped failed manager',
  ],
  ['cut, and carries on', { ended: 'cut', after: { run: 'finished', why: null } }, undefined],
  ['cut, and nobody carries on', { ended: 'cut', after: needs('cut') }, 'stopped cut manager'],
  ['cut by an absence', { ended: 'cut', after: needs('away') }, 'stopped away manager'],
  [
    'stopped by the operator',
    { ended: 'stopped', isStopped: true, stoppedBy: 'operator' },
    'stopped stopped none',
  ],
  [
    'stopped by its manager',
    { ended: 'stopped', isStopped: true, stoppedBy: 'manager' },
    'stopped stopped none',
  ],
  [
    'stopped, and it failed at that',
    { ended: 'failed', isStopped: true, stoppedBy: 'operator', after: needs('failed') },
    'stopped stopped none',
  ],
  ['stopped, and started again since', { ended: 'stopped', isStopped: true }, undefined],
  ['stopped by Flux itself', { ended: 'stopped', after: needs('question') }, undefined],
  ['finished', { ended: 'finished', after: needs('question') }, undefined],
  ['the account is used up', { ...out, after: waits('no_account') }, undefined],
  ['what paid was refused', { ...out, after: needs('sign_in') }, 'stopped sign_in operator'],
  ['the service is lost', { ...out, after: waits('service') }, 'progress service none'],
  ['a try is lost too', { ...out, after: waits('service'), isStillOut: true }, undefined],
  [
    'for too long',
    { ...out, after: needs('service'), isStillOut: true },
    'stopped service manager',
  ],
  [
    'a try after that',
    { ...out, before: needs('service'), after: needs('service'), isStillOut: true },
    undefined,
  ],
  ['waits for an account without a turn', { after: waits('no_account') }, undefined],
  ['a question without a turn', { after: needs('question') }, undefined],
  ['a code of a later version', { after: needs('new') }, undefined],
])('%s', (_, more, expected) => {
  expect(inShort({ ...halt, ...more })).toBe(expected);
});

test.each([
  ['worktree_failed', 'manager'],
  ['held', 'manager'],
  ['away', 'manager'],
  ['context_full', 'manager'],
  ['sign_in', 'operator'],
  ['other_account', 'operator'],
  ['no_answer', 'operator'],
  ['no_agent', 'operator'],
  ['unusable_agent', 'operator'],
])('needs somebody without a turn: %s', (why, who) => {
  const after = needs(why);
  const report = { kind: 'stopped', code: why, needs: who };
  expect(ownReport({ ...halt, after })).toEqual(report);
  expect(ownReport({ ...halt, before: needs('failed'), after })).toEqual(report);
  expect(ownReport({ ...halt, before: after, after })).toBeUndefined();
});
