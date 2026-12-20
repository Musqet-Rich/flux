import type { PrChanged } from '@flux/protocol';
import { expect, test } from 'vitest';

import { githubFixture } from '../test/github-fixture.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prPollerDiff } from './pr-poller-diff.ts';
import type { PrState } from './pr-poller-parse.ts';
import { prPollerParse } from './pr-poller-parse.ts';

// What the poller logs for one PR against what one session's log already says (ADR 0045).

const state = (over: Partial<PrState>): PrState => ({
  repo: 'o/r',
  number: 7,
  url: 'u',
  state: 'OPEN',
  author: 'agent',
  headRef: 'b',
  headSha: 'h1',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: null,
  labels: [],
  reviews: [],
  checks: { state: null, runs: [] },
  ...over,
});

const changed = (change: string, extra: Partial<PrChanged> = {}): PrChanged => ({
  repo: 'o/r',
  number: 7,
  url: 'u',
  change,
  headSha: 'h1',
  ...extra,
});

const fresh = prPollerBaseline.empty();

test('a head first seen is recorded quietly; checks still running or expected say nothing', () => {
  const pending = state({ checks: { state: 'EXPECTED', runs: [] } });
  expect(prPollerDiff(fresh, pending)).toEqual({
    changes: [],
    next: { ...fresh, headSha: 'h1' },
  });
});

test('a failure is told once every check has finished, naming every failing run', () => {
  const runs = [
    { name: 'a', conclusion: 'TIMED_OUT' },
    { name: 'b', conclusion: 'SUCCESS' },
    { name: 'c', conclusion: null },
    { name: 'd', conclusion: 'STARTUP_FAILURE' },
  ];
  const running = prPollerDiff(fresh, state({ checks: { state: 'ERROR', runs } }));
  expect(running.changes).toEqual([]);
  const done = runs.with(2, { name: 'c', conclusion: 'CANCELLED' });
  const { changes } = prPollerDiff(running.next, state({ checks: { state: 'ERROR', runs: done } }));
  expect(changes).toEqual([changed('checks_failed', { failedChecks: ['a', 'c', 'd'] })]);
});

test("the PR author's own comment replies are not told as reviews", () => {
  const reviews = [
    { state: 'COMMENTED', author: 'agent', submittedAt: '2026-12-04T10:00:00Z' },
    { state: 'COMMENTED', author: 'bot', submittedAt: '2026-12-04T11:00:00Z' },
  ];
  expect(prPollerDiff(fresh, state({ reviews })).changes).toEqual([
    changed('review', {
      reviewState: 'COMMENTED',
      reviewer: 'bot',
      reviewedAt: '2026-12-04T11:00:00Z',
    }),
  ]);
});

test('every review submitted since the last one logged is told, in submission order', () => {
  const reviews = [
    { state: 'APPROVED', author: 'y', submittedAt: '2026-12-04T11:00:00Z' },
    // Started earlier as a draft, so listed first, but submitted last.
    { state: 'CHANGES_REQUESTED', author: 'x', submittedAt: '2026-12-04T11:30:00Z' },
    { state: 'COMMENTED', author: 'w', submittedAt: '2026-12-04T09:00:00Z' },
    { state: 'PENDING', author: 'z', submittedAt: '' },
  ].toReversed();
  const logged = prPollerBaseline.fold([
    changed('review', {
      reviewState: 'COMMENTED',
      reviewer: 'w',
      reviewedAt: '2026-12-04T09:00:00Z',
    }),
  ]);
  const { changes, next } = prPollerDiff(logged, state({ reviews }));
  expect(changes).toEqual([
    changed('review', {
      reviewState: 'APPROVED',
      reviewer: 'y',
      reviewedAt: '2026-12-04T11:00:00Z',
    }),
    changed('review', {
      reviewState: 'CHANGES_REQUESTED',
      reviewer: 'x',
      reviewedAt: '2026-12-04T11:30:00Z',
    }),
  ]);
  expect(prPollerDiff(next, state({ reviews })).changes).toEqual([]);
});

test('a second review submitted the same second as one logged is still told', () => {
  const at = '2026-12-04T11:00:00Z';
  const reviews = [
    { state: 'APPROVED', author: 'y', submittedAt: at },
    { state: 'CHANGES_REQUESTED', author: 'x', submittedAt: at },
  ];
  const logged = prPollerBaseline.fold([
    changed('review', { reviewState: 'APPROVED', reviewer: 'y', reviewedAt: at }),
  ]);
  const { changes, next } = prPollerDiff(logged, state({ reviews }));
  expect(changes).toEqual([
    changed('review', { reviewState: 'CHANGES_REQUESTED', reviewer: 'x', reviewedAt: at }),
  ]);
  expect(prPollerDiff(next, state({ reviews })).changes).toEqual([]);
});

test('a review dismissed after it was told is not told again', () => {
  const at = '2026-12-04T11:00:00Z';
  const approved = [{ state: 'APPROVED', author: 'y', submittedAt: at }];
  const { next } = prPollerDiff(fresh, state({ reviews: approved }));
  const dismissed = [{ state: 'DISMISSED', author: 'y', submittedAt: at }];
  expect(prPollerDiff(next, state({ reviews: dismissed })).changes).toEqual([]);
});

test('a merge logged is the end; a close is told once and again only after a reopen', () => {
  const merged = prPollerBaseline.fold([changed('merged')]);
  expect(prPollerDiff(merged, state({ state: 'MERGED', headSha: 'h9' }))).toEqual({
    changes: [],
    next: merged,
  });
  const closed = prPollerBaseline.fold([changed('closed')]);
  expect(prPollerDiff(closed, state({ state: 'CLOSED' })).changes).toEqual([]);
  const reopened = prPollerDiff(closed, state({ state: 'OPEN' })).next;
  expect(prPollerDiff(reopened, state({ state: 'CLOSED' })).changes).toEqual([changed('closed')]);
});

test('a quiet baseline records everything it sees and logs none of it, once', () => {
  const reviews = [{ state: 'APPROVED', author: 'x', submittedAt: 't1' }];
  const old = state({ state: 'MERGED', reviews, checks: { state: 'SUCCESS', runs: [] } });
  expect(prPollerDiff({ ...fresh, quiet: true }, old)).toEqual({
    changes: [],
    next: {
      ...fresh,
      headSha: 'h1',
      verdict: 'h1:passed:0',
      reviewedAt: 't1',
      reviewedKeys: ['x'],
      merged: true,
    },
  });
  const open = state({ state: 'OPEN', checks: { state: 'FAILURE', runs: [] } });
  const { next } = prPollerDiff({ ...fresh, quiet: true }, open);
  expect(prPollerDiff(next, state({ headSha: 'h2' })).changes).toEqual([
    changed('head', { headSha: 'h2' }),
  ]);
});

test('the baseline keeps the last head through a change it does not know', () => {
  const base = prPollerBaseline.fold([
    changed('checks_failed'),
    changed('labelled', { headSha: '' }),
  ]);
  expect(base).toEqual({ ...fresh, headSha: 'h1', verdict: 'h1:failed' });
  expect(prPollerDiff(base, state({ headSha: 'h2', state: 'CLOSED' })).changes).toEqual([
    changed('head', { headSha: 'h2' }),
    changed('closed', { headSha: 'h2' }),
  ]);
});

// Captured answers: an open dependabot PR of ours whose audit failed (each check also has a
// skipped run of the same name), merged ones, and two of cli/cli's with bot and human reviews.
const toldOf = (name: string) => {
  const { body, slots } = githubFixture(name);
  const { prs } = prPollerParse(body, slots);
  // toEqual passes over the fields a change leaves undefined.
  return (key: string) =>
    prPollerDiff(fresh, prs.get(key) as PrState).changes.map((c) => ({
      change: c.change,
      failedChecks: c.failedChecks,
      reviewer: c.reviewer,
      reviewState: c.reviewState,
    }));
};

test('a first sight of real PRs tells failed checks by name, every review, and the merge', () => {
  const batch = toldOf('pr-batch');
  expect(batch('acme-acme/flux#104')).toEqual([
    { change: 'checks_failed', failedChecks: ['audit (prod deps, fail on high or critical)'] },
    { change: 'closed' },
  ]);
  expect(batch('acme-acme/flux#147')).toEqual([{ change: 'checks_passed' }, { change: 'merged' }]);
  const reviewed = toldOf('pr-reviews');
  expect(reviewed('cli/cli#15239')).toEqual([
    { change: 'checks_passed' },
    { change: 'review', reviewer: 'copilot-pull-request-reviewer', reviewState: 'COMMENTED' },
    { change: 'review', reviewer: 'babakks', reviewState: 'APPROVED' },
    { change: 'merged' },
  ]);
  expect(reviewed('cli/cli#15237')).toEqual([
    { change: 'review', reviewer: 'copilot-pull-request-reviewer', reviewState: 'COMMENTED' },
    { change: 'closed' },
  ]);
});

test('every check skipped is told as nothing; a pass after one is', () => {
  const skipped = [
    { name: 'lint', conclusion: 'SKIPPED' },
    { name: 'test', conclusion: 'SKIPPED' },
  ];
  const quiet = prPollerDiff(fresh, state({ checks: { state: 'SUCCESS', runs: skipped } }));
  expect(quiet.changes).toEqual([]);
  const runs = skipped.map((r) => ({ name: r.name, conclusion: 'SUCCESS' }));
  const done = prPollerDiff(quiet.next, state({ checks: { state: 'SUCCESS', runs } }));
  expect(done.changes).toEqual([changed('checks_passed')]);
});

test('a pass on more checks than the one told is news; the same checks passing again is not', () => {
  // Before an arming label, one ungated check passes alone and the rest are skipped.
  const gated = [
    { name: 'lint', conclusion: 'SKIPPED' },
    { name: 'test', conclusion: 'SKIPPED' },
  ];
  const notes = { name: 'notes', conclusion: 'SUCCESS' };
  const early = [notes, ...gated];
  const first = prPollerDiff(fresh, state({ checks: { state: 'SUCCESS', runs: early } }));
  expect(first.changes).toEqual([changed('checks_passed')]);
  expect(first.next.verdict).toBe('h1:passed:1');
  // The label arms the rest: they run, then pass.
  const running = gated.map((r) => ({ name: r.name, conclusion: null }));
  const armed = [notes, ...running];
  const mid = prPollerDiff(first.next, state({ checks: { state: 'PENDING', runs: armed } }));
  expect(mid).toEqual({ changes: [], next: first.next });
  const all = armed.map((r) => ({ name: r.name, conclusion: 'SUCCESS' }));
  const done = prPollerDiff(mid.next, state({ checks: { state: 'SUCCESS', runs: all } }));
  expect(done.changes).toEqual([changed('checks_passed')]);
  // Another label run lists every job again, skipped, and the ungated one passing twice: no news.
  const relabelled = [...all, notes, ...gated];
  const again = prPollerDiff(done.next, state({ checks: { state: 'SUCCESS', runs: relabelled } }));
  expect(again.changes).toEqual([]);
  // Fewer listed (the window of 50 shifting) is no news either.
  expect(
    prPollerDiff(done.next, state({ checks: { state: 'SUCCESS', runs: early } })).changes,
  ).toEqual([]);
  // A re-run of the same checks passing again, or a pass folded from the log, is not told again.
  expect(
    prPollerDiff(done.next, state({ checks: { state: 'SUCCESS', runs: all } })).changes,
  ).toEqual([]);
  const folded = { ...fresh, headSha: 'h1', verdict: 'h1:passed' };
  expect(prPollerDiff(folded, state({ checks: { state: 'SUCCESS', runs: all } })).changes).toEqual(
    [],
  );
});

test('a merge conflict is told once, until GitHub calls the PR mergeable again (ADR 0063 § 7)', () => {
  const seen = prPollerDiff(fresh, state({})).next;
  const conflicted = prPollerDiff(seen, state({ mergeable: 'CONFLICTING' }));
  expect(conflicted.changes).toEqual([changed('conflict')]);
  expect(prPollerDiff(conflicted.next, state({ mergeable: 'CONFLICTING' })).changes).toEqual([]);
  // UNKNOWN is GitHub still working it out after a push: it neither tells nor clears.
  const unknown = prPollerDiff(conflicted.next, state({ mergeable: 'UNKNOWN', headSha: 'h2' }));
  expect(unknown.changes).toEqual([changed('head', { headSha: 'h2' })]);
  const again = prPollerDiff(unknown.next, state({ mergeable: 'CONFLICTING', headSha: 'h2' }));
  expect(again.changes).toEqual([]);
  const resolved = prPollerDiff(again.next, state({ headSha: 'h2' }));
  expect(resolved.next.conflict).toBe(false);
  const reconflicted = prPollerDiff(
    resolved.next,
    state({ mergeable: 'CONFLICTING', headSha: 'h2' }),
  );
  expect(reconflicted.changes).toEqual([changed('conflict', { headSha: 'h2' })]);
});

test('a conflict on a quiet baseline is recorded, not told; one on a closed PR is not a conflict', () => {
  const quiet = prPollerDiff({ ...fresh, quiet: true }, state({ mergeable: 'CONFLICTING' }));
  expect(quiet.changes).toEqual([]);
  expect(prPollerDiff(quiet.next, state({ mergeable: 'CONFLICTING' })).changes).toEqual([]);
  const closed = prPollerDiff(fresh, state({ state: 'CLOSED', mergeable: 'CONFLICTING' }));
  expect(closed.changes).toEqual([changed('closed')]);
});

test('a conflict folded from the log is told again if it stands: the log never says it cleared', () => {
  const base = prPollerBaseline.fold([changed('conflict')]);
  expect(base.conflict).toBe(false);
  expect(prPollerDiff(base, state({ mergeable: 'CONFLICTING' })).changes).toEqual([
    changed('conflict'),
  ]);
});

test('a standing baseline records the verdict and a conflict, once, and still tells the end', () => {
  const passed = { state: 'SUCCESS', runs: [{ name: 'ci', conclusion: 'SUCCESS' }] };
  const first = prPollerDiff(
    { ...fresh, standing: true },
    state({ state: 'MERGED', mergeable: 'CONFLICTING', checks: passed }),
  );
  expect(first.changes).toEqual([changed('merged')]);
  expect(first.next.standing).toBe(false);
  const open = prPollerDiff({ ...fresh, standing: true }, state({ mergeable: 'CONFLICTING' }));
  expect(open.next.conflict).toBe(true);
  expect(prPollerDiff(open.next, state({ mergeable: 'CONFLICTING' })).changes).toEqual([]);
});
