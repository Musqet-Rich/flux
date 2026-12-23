import { expect, test, vi } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prPollerHarness } from '../test/pr-poller-harness.ts';

// The PR poller (ADR 0045) over the real log and session store, GitHub faked at the `gh`
// boundary. The first four tests are the ADR's four rules, one each.

const url = 'https://github.com/o/r/pull/7';

test('rule 1: only the watch list is polled; a PR joins it when published, leaves when merged', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'OPEN' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'MERGED' });
  await h.poller.tick();
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(2);
  expect(h.changes('s1')).toEqual([
    { repo: 'o/r', number: 7, url, change: 'merged', headSha: 'sha1' },
  ]);
  expect(h.poller.cache.refs()).toEqual([]);
});

test('rule 1: a PR leaves the list when its session is archived', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.sessions.setArchived('s1', true);
  await h.poller.tick();
  expect(h.github.queries).toEqual([]);
  expect(h.poller.cache.refs()).toEqual([]);
});

test('rule 1: a session that does not exist cannot watch anything', () => {
  const h = prPollerHarness();
  h.publish('ghost', 'o/r', 7);
  expect(h.poller.cache.refs()).toEqual([]);
});

test('rule 2: the query names each watched PR and never lists or searches a repository', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(h.github.queries[0]).toContain('pullRequest(number: 7)');
  expect(h.github.queries[0]).not.toMatch(/pullRequests\(|search\(|headRefName:/u);
});

test('rule 3: every watched PR across every repo goes in one query, split only past 25', async () => {
  const h = prPollerHarness();
  const watched = [
    ['o/r', 7],
    ['o/other', 3],
    ['p/q', 1],
    ...Array.from({ length: 23 }, (_, i) => ['o/r', i + 10] as const),
  ] as const;
  for (const [repo, n] of watched) h.github.set(`${repo}#${n}`, {});
  for (const [repo, n] of watched.slice(0, 3)) h.publish('s1', repo, n);
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(1);
  expect(h.github.queries[0]).toMatch(/r2: repository\(owner: "p", name: "q"\)/u);
  for (const [repo, n] of watched.slice(3)) h.publish('s1', repo, n);
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(3);
  expect(h.poller.cache.refs()).toHaveLength(26);
});

test('rule 4: with nothing watched the poller makes no call and waits the interval', async () => {
  const h = prPollerHarness();
  h.poller.start();
  await h.poller.tick();
  await h.poller.tick();
  expect(h.github.queries).toEqual([]);
  expect(h.delays).toEqual([60_000, 60_000, 60_000]);
});

test('logs a new head, its checks verdict once, and a new review, to every owner', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1', checks: 'PENDING' });
  h.publish('s1', 'o/r', 7);
  h.poller.watch('s2', { owner: 'o', name: 'r', number: 7 });
  await h.poller.tick();
  const review = { state: 'APPROVED', author: 'octo', submittedAt: '2026-12-04T20:05:00Z' };
  h.github.set('o/r#7', { head: 'b2', checks: 'FAILURE', failed: ['e2e'], reviews: [review] });
  await h.poller.tick();
  await h.poller.tick();
  const base = { repo: 'o/r', number: 7, url, headSha: 'b2' };
  const expected = [
    { ...base, change: 'head' },
    { ...base, change: 'checks_failed', failedChecks: ['e2e'] },
    {
      ...base,
      change: 'review',
      reviewState: 'APPROVED',
      reviewer: 'octo',
      reviewedAt: review.submittedAt,
    },
  ];
  expect(h.changes('s1')).toEqual(expected);
  expect(h.changes('s2')).toEqual(expected);
});

test('after a restart nothing already told is told again', async () => {
  const first = prPollerHarness();
  first.poller.start();
  first.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS' });
  first.publish('s1', 'o/r', 7);
  await first.poller.tick();
  const again = prPollerHarness(first.db);
  again.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS' });
  again.poller.start();
  await again.poller.tick();
  again.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', state: 'CLOSED' });
  await again.poller.tick();
  expect(again.changes('s1')).toEqual([
    { repo: 'o/r', number: 7, url, change: 'checks_passed', headSha: 'a1' },
    { repo: 'o/r', number: 7, url, change: 'closed', headSha: 'a1' },
  ]);
});

test('a PR whose end is already logged is not watched again after a restart', () => {
  const first = prPollerHarness();
  first.log.append('s1', {
    type: 'pr.changed',
    payload: { repo: 'o/r', number: 7, url, change: 'merged', headSha: 'a1' },
  });
  first.publish('s1', 'o/r', 7);
  expect(first.poller.cache.refs()).toEqual([]);
});

test('a PR GitHub answers null for leaves the list', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 404);
  await h.poller.tick();
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(1);
});

test('backs off while GitHub fails, at least 15 minutes on a rate limit, then recovers', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.github.fail('gh: something broke');
  await h.poller.tick();
  await h.poller.tick();
  h.github.fail('API rate limit exceeded for user');
  await h.poller.tick();
  h.github.fail(null);
  await h.poller.tick();
  expect(h.delays).toEqual([120_000, 240_000, 900_000, 60_000]);
});

test('pauses until the reset when the GraphQL budget runs low', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.github.budget(150, '2026-12-04T20:30:00Z');
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await h.poller.tick();
  expect(logged.mock.calls).toEqual([
    [expect.stringMatching(/budget is low: no poll for 31 min/u)],
  ]);
  logged.mockRestore();
  expect(h.delays).toEqual([30 * 60_000 + 1000]);
});

test('stop cancels the next poll and a poll in flight logs nothing', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'MERGED' });
  h.publish('s1', 'o/r', 7);
  const poll = h.poller.tick();
  h.poller.stop();
  await poll;
  expect(h.changes('s1')).toEqual([]);
  expect(h.delays).toEqual([]);
});

test('the PR tools: `known` keeps the last state read, past a merge and past NOT_FOUND', async () => {
  const h = prPollerHarness();
  const ref = { owner: 'o', name: 'r', number: 7 };
  const gone = { owner: 'o', name: 'r', number: 8 };
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.publish('s1', 'o/r', 8);
  expect(h.poller.known(ref)).toBeUndefined();
  await h.poller.tick();
  expect(h.poller.known(ref)).toMatchObject({
    at: '2026-12-04T20:00:00.000Z',
    state: { state: 'OPEN', headSha: 'sha1' },
  });
  expect(h.poller.known(gone)).toEqual({ state: null, at: '2026-12-04T20:00:00.000Z' });
  h.github.set('o/r#7', { state: 'MERGED' });
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  expect(h.poller.known(ref)?.state?.state).toBe('MERGED');
});

test('the PR tools: `polled` resolves true at the next poll, fetched or failed, false once halted', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  const first = h.poller.polled();
  const second = h.poller.polled();
  h.github.fail('boom');
  await h.poller.tick();
  expect(await Promise.all([first, second])).toEqual([true, true]);
  const third = h.poller.polled();
  h.poller.halt();
  expect(await third).toBe(false);
  expect(await h.poller.polled()).toBe(false);
});

// A cancelled flux_pr (its MCP call cancelled, its control connection closed) must not sit
// in the list until the next poll, which under a backoff may be half an hour away.
test('the PR tools: a `polled` whose signal aborts leaves the list and is never woken', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  const gone = new AbortController();
  const left = h.poller.polled(gone.signal);
  const stays = h.poller.polled(new AbortController().signal);
  const never = h.poller.polled(AbortSignal.abort());
  gone.abort();
  await h.poller.tick();
  expect(await stays).toBe(true);
  expect(await prControlRig.pending(left)).toBe(true);
  expect(await prControlRig.pending(never)).toBe(true);
});
