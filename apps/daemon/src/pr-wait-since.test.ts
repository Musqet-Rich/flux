import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { PrState } from './pr-poller-parse.ts';
import { prWaitSince } from './pr-wait-since.ts';

// What a flux_pr_wait re-issued after a restart measures against (ADR 0045 § 5). Through the real
// tool and poller in pr-control-since.test.ts; the edges here.

const since = Date.parse('2026-12-04T19:59:00Z');
const ref = { owner: 'o', name: 'r', number: 7 };

const review = (submittedAt: string) => ({ state: 'APPROVED', author: 'rev', submittedAt });

const pr = (reviews: PrState['reviews']): PrState => ({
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
  reviews,
  checks: { state: 'PENDING', runs: [] },
});

const event = (type: string, ts: string, payload: unknown): FluxEvent => ({
  seq: 1,
  ts,
  session: 's1',
  type,
  payload,
});

const changed = (ts: string, repo = 'o/r', number = 7): FluxEvent =>
  event('pr.changed', ts, { repo, number, url: 'u', change: 'head', headSha: 'sha2' });

const unread = (): FluxEvent[] => {
  throw new Error('read');
};

test('a fresh wait measures from the state read, and reads no history', () => {
  const from = pr([review('2026-12-04T19:59:30Z')]);
  expect(prWaitSince.baseline('change', from, undefined, unread, ref)).toEqual({
    from,
    changed: false,
  });
});

test('a review or change wait drops reviews submitted since; one with no time stays', () => {
  const old = review('2026-12-04T19:58:00Z');
  const undated = review('');
  const from = pr([old, undated, review('2026-12-04T19:59:00Z')]);
  for (const until of ['review', 'change'] as const) {
    expect(prWaitSince.baseline(until, from, since, () => [], ref).from.reviews).toEqual([
      old,
      undated,
    ]);
  }
  // GitHub's time is to the second: a review in the first call's second counts as since.
  expect(prWaitSince.baseline('review', from, since + 500, () => [], ref).from.reviews).toEqual([
    old,
    undated,
  ]);
  expect(prWaitSince.baseline('checks', from, since, () => [], ref)).toEqual({
    from,
    changed: false,
  });
});

test('only a pr.changed about this PR logged since counts, and only for a change wait', () => {
  const from = pr([]);
  const at = (history: FluxEvent[], until: 'change' | 'merged' = 'change') =>
    prWaitSince.baseline(until, from, since, () => history, ref).changed;
  expect(at([changed('2026-12-04T19:59:00Z')])).toBe(true);
  expect(at([changed('2026-12-04T19:59:00Z')], 'merged')).toBe(false);
  expect(at([changed('2026-12-04T19:58:59Z')])).toBe(false);
  expect(at([changed('2026-12-04T19:59:30Z', 'o/r', 8)])).toBe(false);
  expect(at([changed('2026-12-04T19:59:30Z', 'not a repo')])).toBe(false);
  expect(at([event('pr.published', '2026-12-04T19:59:30Z', { repo: 'o/r' })])).toBe(false);
});

test('a review wait is met only by a logged review, a change wait by any change', () => {
  const from = pr([]);
  const reviewed = event('pr.changed', '2026-12-04T19:59:30Z', {
    repo: 'o/r',
    number: 7,
    url: 'u',
    change: 'review',
    headSha: 'abc123',
  });
  const at = (history: FluxEvent[], until: 'review' | 'change') =>
    prWaitSince.baseline(until, from, since, () => history, ref).changed;
  expect(at([reviewed], 'review')).toBe(true);
  expect(at([changed('2026-12-04T19:59:30Z')], 'review')).toBe(false);
  expect(at([reviewed], 'change')).toBe(true);
});
