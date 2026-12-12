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

const met = (
  until: Parameters<typeof prWaitMet>[0]['until'],
  from: PrState,
  now: PrState,
  sha?: string,
  prior?: PrState,
) =>
  prWaitMet({
    until,
    from,
    now,
    ...(sha === undefined ? {} : { sha }),
    ...(prior === undefined ? {} : { prior }),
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
  expect(met('checks', pr(), pr())).toBeNull();
  expect(met('checks', pr(), pr({ checks: passed }))).toBe('met');
  expect(met('checks', pr(), pr({ checks: failed }))).toBe('met');
});

test('checks: a failure while others still run is not yet the answer', () => {
  const partial = {
    state: 'FAILURE',
    runs: [
      { name: 'lint', conclusion: 'FAILURE' },
      { name: 'test', conclusion: null },
    ],
  };
  expect(met('checks', pr(), pr({ checks: partial }))).toBeNull();
});

test('checks: none reported yet keeps waiting', () => {
  expect(met('checks', pr(), pr({ checks: { state: null, runs: [] } }))).toBeNull();
  expect(met('checks', pr(), pr({ checks: { state: 'SUCCESS', runs: [] } }))).toBeNull();
});

test('checks: with a sha, only that head answers, matched by prefix in any case', () => {
  const old = pr({ headSha: 'old999', checks: passed });
  expect(met('checks', old, old, 'abc')).toBeNull();
  expect(met('checks', old, pr({ checks: passed }), 'ABC1')).toBe('met');
});

test('review: a review not there when the wait began answers; the author replying does not', () => {
  const first = { state: 'APPROVED', author: 'bot', submittedAt: '2026-12-05T10:00:00Z' };
  const reply = { state: 'COMMENTED', author: 'agent', submittedAt: '2026-12-05T10:01:00Z' };
  const from = pr({ reviews: [first] });
  expect(met('review', from, from)).toBeNull();
  expect(met('review', from, pr({ reviews: [first, reply] }))).toBeNull();
  // A pending review (the login's own draft) is not a review yet.
  const draft = { state: 'PENDING', author: 'me', submittedAt: '' };
  expect(met('review', from, pr({ reviews: [first, draft] }))).toBeNull();
  expect(met('change', from, pr({ reviews: [first, draft] }))).toBeNull();
  const again = { ...first, state: 'CHANGES_REQUESTED', submittedAt: '2026-12-05T10:02:00Z' };
  expect(met('review', from, pr({ reviews: [first, again] }))).toBe('met');
});

test('change: any change to the state, head, checks, reviews or labels, but not mergeability', () => {
  const from = pr();
  expect(met('change', from, pr({ mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }))).toBeNull();
  expect(met('change', from, pr({ headSha: 'def' }))).toBe('met');
  expect(met('change', from, pr({ labels: ['review-me'] }))).toBe('met');
  expect(met('change', from, pr({ reviewDecision: 'APPROVED' }))).toBe('met');
});

test('clean: answered by merge state CLEAN on the head; stuck on a conflict or failed checks', () => {
  expect(met('clean', pr(), pr())).toBeNull();
  expect(met('clean', pr(), pr({ mergeStateStatus: 'CLEAN' }))).toBe('met');
  expect(met('clean', pr(), pr({ mergeStateStatus: 'CLEAN' }), 'fff')).toBeNull();
  expect(met('clean', pr(), pr({ mergeStateStatus: 'DIRTY' }))).toBe('stuck');
  expect(met('clean', pr(), pr({ checks: failed }))).toBe('stuck');
  expect(met('clean', pr(), pr({ checks: passed }))).toBeNull();
  expect(met('clean', pr(), pr({ mergeStateStatus: 'HAS_HOOKS' }))).toBe('met');
  expect(met('clean', pr(), pr({ mergeStateStatus: 'DRAFT' }))).toBe('stuck');
  expect(met('clean', pr(), pr({ mergeStateStatus: 'BEHIND' }))).toBe('stuck');
  expect(met('clean', pr(), pr({ mergeStateStatus: 'UNSTABLE' }))).toBeNull();
});

test('merged: only the merge answers; a close ends the wait, as it ends every other', () => {
  expect(met('merged', pr(), pr({ checks: passed }))).toBeNull();
  expect(met('merged', pr(), pr({ state: 'MERGED' }))).toBe('met');
  expect(met('merged', pr(), pr({ state: 'CLOSED' }))).toBe('ended');
  expect(met('checks', pr(), pr({ state: 'MERGED' }))).toBe('ended');
  expect(met('review', pr(), pr({ state: 'CLOSED' }))).toBe('ended');
  expect(met('change', pr(), pr({ state: 'CLOSED' }))).toBe('met');
  // Already closed when the wait began: still closed is no change.
  expect(met('change', pr({ state: 'CLOSED' }), pr({ state: 'CLOSED' }))).toBe('ended');
});

test('a checks or clean wait on a named commit ends when another head holds for two reads', () => {
  const from = pr({ headSha: 'old999' });
  const other = pr({ headSha: 'fff000', checks: passed });
  expect(met('checks', from, pr({ headSha: 'old999' }), 'abc1')).toBeNull();
  // One read of another head is not enough: it may be between two quick pushes.
  expect(met('checks', from, other, 'abc1')).toBeNull();
  expect(met('checks', from, other, 'abc1', from)).toBeNull();
  expect(met('checks', from, other, 'abc1', other)).toBe('moved');
  expect(met('clean', from, pr({ headSha: 'fff000' }), 'abc1', other)).toBe('moved');
  // One read from a replica behind, showing an older head again, is no move.
  expect(met('checks', other, from, 'fff0', other)).toBeNull();
  // No commit named, or a wait that is not about the head: nothing to move past.
  expect(met('checks', from, other, undefined, other)).toBe('met');
  expect(met('review', from, other, 'abc1', other)).toBeNull();
});

// The grace a head may show no check for (`noChecksGraceMs`).
const noChecksGraceMs = 3 * 60_000;

// A checks wait whose head was first read `headAgeMs` ago.
const look = (now: PrState, headAgeMs: number, sha?: string) =>
  prWaitMet({ until: 'checks', from: pr(), now, headAgeMs, ...(sha === undefined ? {} : { sha }) });

test('change: a rollup for another commit than the head is no change of the checks', () => {
  const other = pr({ checks: { state: 'PENDING', runs: [] } });
  expect(met('change', pr({ checks: passed }), other)).toBeNull();
  expect(met('change', other, pr({ checks: passed }))).toBe('met');
});

test('checks: a head with no check at all past the grace has no CI; pending is not none', () => {
  const none = pr({ checks: { state: null, runs: [] } });
  expect(look(none, noChecksGraceMs - 1)).toBeNull();
  expect(look(none, noChecksGraceMs)).toBe('no_checks');
  expect(look(none, noChecksGraceMs, 'abc')).toBe('no_checks');
  // Another head than the one named, a rollup for another commit, or a wait on something else.
  expect(look(none, noChecksGraceMs, 'fff')).toBeNull();
  expect(look(pr({ checks: { state: 'PENDING', runs: [] } }), noChecksGraceMs)).toBeNull();
  expect(met('clean', pr(), none)).toBeNull();
  // No age given counts as just read.
  expect(met('checks', pr(), none)).toBeNull();
});

const skipped: PrState['checks'] = {
  state: 'SUCCESS',
  runs: [
    { name: 'lint', conclusion: 'SKIPPED' },
    { name: 'test', conclusion: 'SKIPPED' },
  ],
};

test('checks: every check skipped is not finished, and past the grace ends as no CI run', () => {
  const all = pr({ checks: skipped });
  expect(met('checks', pr(), all)).toBeNull();
  expect(look(all, noChecksGraceMs - 1)).toBeNull();
  expect(look(all, noChecksGraceMs)).toBe('no_checks');
  // One check that ran (a label check, release notes) is a finished set; skipped ones count too.
  const one = pr({
    checks: { state: 'SUCCESS', runs: [...skipped.runs, { name: 'notes', conclusion: 'SUCCESS' }] },
  });
  expect(met('checks', pr(), one)).toBe('met');
});

test('checks and clean: a read that is not firm gives no verdict; other waits do not care', () => {
  const loose = (until: Parameters<typeof prWaitMet>[0]['until'], now: PrState) =>
    prWaitMet({ until, from: pr(), now, firm: false, headAgeMs: noChecksGraceMs });
  expect(loose('checks', pr({ checks: passed }))).toBeNull();
  expect(loose('checks', pr({ checks: { state: null, runs: [] } }))).toBeNull();
  expect(loose('clean', pr({ checks: passed, mergeStateStatus: 'CLEAN' }))).toBeNull();
  expect(loose('clean', pr({ mergeStateStatus: 'DIRTY' }))).toBeNull();
  expect(loose('change', pr({ checks: passed }))).toBe('met');
  expect(loose('checks', pr({ state: 'MERGED' }))).toBe('ended');
});

test('checks: every listed check skipped while the rollup is pending is a check past those read', () => {
  const capped = pr({ checks: { state: 'PENDING', runs: skipped.runs } });
  expect(look(capped, noChecksGraceMs)).toBeNull();
});

test('CI a labelling armed holds no_checks and a clean verdict, but not a branch behind', () => {
  const labelled = '2026-12-04T20:00:04Z';
  const running = {
    labellings: [labelled],
    runs: [{ at: '2026-12-04T20:00:07Z', done: false }],
    checks: { state: null, runs: [] },
  };
  const nowMs = Date.parse(labelled) + 10 * 60_000;
  const judged = (now: PrState, until: 'checks' | 'clean') =>
    prWaitMet({ until, from: pr(), now, headAgeMs: 10 * 60_000, nowMs });
  expect(judged(pr(running), 'checks')).toBeNull();
  const done = { ...running, runs: [{ at: '2026-12-04T20:00:07Z', done: true }] };
  expect(judged(pr(done), 'checks')).toBe('no_checks');
  expect(judged(pr({ ...running, mergeStateStatus: 'CLEAN' }), 'clean')).toBeNull();
  expect(judged(pr({ ...running, mergeStateStatus: 'BEHIND' }), 'clean')).toBe('stuck');
});
