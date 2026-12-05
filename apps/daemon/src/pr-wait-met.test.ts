import { expect, test } from 'vitest';

import type { PrState } from './pr-poller-parse.ts';
import { prWaitMet } from './pr-wait-met.ts';

// When a flux_pr_wait is answered, from the state it began at and the state now.

const pr = (over: Partial<PrState> = {}): PrState => ({
  repo: 'o/r',
  number: 7,
  url: 'https://github.com/o/r/pull/7',
  state: 'OPEN',
  author: 'agent',
  headRef: 'feature',
  headSha: 'abc123',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  reviewDecision: null,
  labels: [],
  reviews: [],
  checks: { state: 'PENDING', runs: [{ name: 'test', conclusion: null }] },
  ...over,
});

const passed: PrState['checks'] = {
  state: 'SUCCESS',
  runs: [{ name: 'test', conclusion: 'SUCCESS' }],
};
const failed: PrState['checks'] = {
  state: 'FAILURE',
  runs: [
    { name: 'lint', conclusion: 'FAILURE' },
    { name: 'test', conclusion: 'SUCCESS' },
  ],
};

test('checks: answered once every check on the head has finished, passed or failed', () => {
  expect(prWaitMet('checks', pr(), pr())).toBeNull();
  expect(prWaitMet('checks', pr(), pr({ checks: passed }))).toBe('met');
  expect(prWaitMet('checks', pr(), pr({ checks: failed }))).toBe('met');
});

test('checks: a failure while others still run is not yet the answer', () => {
  const partial = {
    state: 'FAILURE',
    runs: [
      { name: 'lint', conclusion: 'FAILURE' },
      { name: 'test', conclusion: null },
    ],
  };
  expect(prWaitMet('checks', pr(), pr({ checks: partial }))).toBeNull();
});

test('checks: none reported yet keeps waiting', () => {
  expect(prWaitMet('checks', pr(), pr({ checks: { state: null, runs: [] } }))).toBeNull();
  expect(prWaitMet('checks', pr(), pr({ checks: { state: 'SUCCESS', runs: [] } }))).toBeNull();
});

test('checks: with a sha, only that head answers, matched by prefix in any case', () => {
  const old = pr({ headSha: 'old999', checks: passed });
  expect(prWaitMet('checks', old, old, 'abc')).toBeNull();
  expect(prWaitMet('checks', old, pr({ checks: passed }), 'ABC1')).toBe('met');
});

test('review: a review not there when the wait began answers; the author replying does not', () => {
  const first = { state: 'APPROVED', author: 'bot', submittedAt: '2026-12-05T10:00:00Z' };
  const reply = { state: 'COMMENTED', author: 'agent', submittedAt: '2026-12-05T10:01:00Z' };
  const from = pr({ reviews: [first] });
  expect(prWaitMet('review', from, from)).toBeNull();
  expect(prWaitMet('review', from, pr({ reviews: [first, reply] }))).toBeNull();
  // A pending review (the login's own draft) is not a review yet.
  const draft = { state: 'PENDING', author: 'me', submittedAt: '' };
  expect(prWaitMet('review', from, pr({ reviews: [first, draft] }))).toBeNull();
  expect(prWaitMet('change', from, pr({ reviews: [first, draft] }))).toBeNull();
  const again = { ...first, state: 'CHANGES_REQUESTED', submittedAt: '2026-12-05T10:02:00Z' };
  expect(prWaitMet('review', from, pr({ reviews: [first, again] }))).toBe('met');
});

test('change: any change to the state, head, checks, reviews or labels, but not mergeability', () => {
  const from = pr();
  expect(
    prWaitMet('change', from, pr({ mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' })),
  ).toBeNull();
  expect(prWaitMet('change', from, pr({ headSha: 'def' }))).toBe('met');
  expect(prWaitMet('change', from, pr({ labels: ['review-me'] }))).toBe('met');
  expect(prWaitMet('change', from, pr({ reviewDecision: 'APPROVED' }))).toBe('met');
});

test('clean: answered by merge state CLEAN on the head; stuck on a conflict or failed checks', () => {
  expect(prWaitMet('clean', pr(), pr())).toBeNull();
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'CLEAN' }))).toBe('met');
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'CLEAN' }), 'fff')).toBeNull();
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'DIRTY' }))).toBe('stuck');
  expect(prWaitMet('clean', pr(), pr({ checks: failed }))).toBe('stuck');
  expect(prWaitMet('clean', pr(), pr({ checks: passed }))).toBeNull();
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'HAS_HOOKS' }))).toBe('met');
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'DRAFT' }))).toBe('stuck');
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'BEHIND' }))).toBe('stuck');
  expect(prWaitMet('clean', pr(), pr({ mergeStateStatus: 'UNSTABLE' }))).toBeNull();
});

test('merged: only the merge answers; a close ends the wait, as it ends every other', () => {
  expect(prWaitMet('merged', pr(), pr({ checks: passed }))).toBeNull();
  expect(prWaitMet('merged', pr(), pr({ state: 'MERGED' }))).toBe('met');
  expect(prWaitMet('merged', pr(), pr({ state: 'CLOSED' }))).toBe('ended');
  expect(prWaitMet('checks', pr(), pr({ state: 'MERGED' }))).toBe('ended');
  expect(prWaitMet('review', pr(), pr({ state: 'CLOSED' }))).toBe('ended');
  expect(prWaitMet('change', pr(), pr({ state: 'CLOSED' }))).toBe('met');
});

test('a checks or clean wait on a named commit ends when another commit becomes the head', () => {
  const from = pr({ headSha: 'old999' });
  expect(prWaitMet('checks', from, pr({ headSha: 'old999' }), 'abc1')).toBeNull();
  expect(prWaitMet('checks', from, pr({ headSha: 'fff000', checks: passed }), 'abc1')).toBe(
    'moved',
  );
  expect(prWaitMet('clean', from, pr({ headSha: 'fff000' }), 'abc1')).toBe('moved');
  // No commit named, or a wait that is not about the head: nothing to move past.
  expect(prWaitMet('checks', from, pr({ headSha: 'fff000' }))).toBeNull();
  expect(prWaitMet('review', from, pr({ headSha: 'fff000' }), 'abc1')).toBeNull();
});
