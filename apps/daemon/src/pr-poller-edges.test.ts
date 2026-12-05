import { expect, test } from 'vitest';

import { prPollerHarness } from '../test/pr-poller-harness.ts';

// The PR poller (ADR 0045) at its edges: answers GitHub could not give, a close and a reopen,
// PRs from before the poller, a session archived mid-poll, a log that refuses a row, the timer.

const url = 'https://github.com/o/r/pull/7';
const pr = (change: string, headSha = 'sha1') => ({ repo: 'o/r', number: 7, url, change, headSha });

test('a PR GitHub will not show (FORBIDDEN) stays watched, and its merge is told later', async () => {
  const h = prPollerHarness();
  h.github.forbid('o/r#7');
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'MERGED' });
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(2);
  expect(h.changes('s1')).toEqual([pr('merged')]);
});

test('a closed PR leaves the list; published again and reopened, its next close is told', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'CLOSED' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  h.github.set('o/r#7', { state: 'OPEN' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'CLOSED' });
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([pr('closed'), pr('closed')]);
});

test("a box's first start records every PR quietly, of older ones only each session's newest", async () => {
  const h = prPollerHarness();
  const review = { state: 'APPROVED', author: 'x', submittedAt: '2026-12-04T19:40:00Z' };
  h.github.set('o/r#7', { checks: 'SUCCESS', reviews: [review], state: 'MERGED' });
  h.github.set('o/r#8', { checks: 'SUCCESS', reviews: [review] });
  h.publishedAt('s1', 'o/r', 6, '2026-10-01T09:00:00Z');
  h.publishedAt('s1', 'o/r', 8, '2026-11-01T09:00:00Z');
  h.publishedAt('s2', 'o/r', 7, '2026-12-04T19:30:00Z');
  h.poller.start();
  expect(h.poller.cache.refs().map((ref) => ref.number)).toEqual([8, 7]);
  await h.poller.tick();
  h.github.set('o/r#8', { checks: 'SUCCESS', reviews: [review], state: 'MERGED' });
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([{ ...pr('merged'), number: 8, url: url.replace('7', '8') }]);
  expect(h.changes('s2')).toEqual([]);
});

test('a later start reads the kept list: a quiet PR merged while the daemon was down is told', async () => {
  const before = prPollerHarness();
  before.github.set('o/r#7', { checks: 'SUCCESS' });
  before.publishedAt('s1', 'o/r', 7, '2026-12-04T19:30:00Z');
  before.poller.start();
  await before.poller.tick();
  before.poller.stop();
  const after = prPollerHarness(before.db);
  after.github.set('o/r#7', { checks: 'SUCCESS', state: 'MERGED' });
  after.publishedAt('s1', 'o/r', 9, '2026-12-04T19:50:00Z');
  after.poller.start();
  expect(after.poller.cache.refs().map((ref) => ref.number)).toEqual([7]);
  await after.poller.tick();
  expect(after.changes('s1')).toEqual([pr('merged')]);
  expect(after.db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()?.['n']).toBe(0);
});

test('a PR closed, reopened and published again is still watched after a restart', async () => {
  const before = prPollerHarness();
  before.poller.start();
  before.github.set('o/r#7', { state: 'CLOSED' });
  before.publish('s1', 'o/r', 7);
  await before.poller.tick();
  before.github.set('o/r#7', { state: 'OPEN' });
  before.publish('s1', 'o/r', 7);
  await before.poller.tick();
  before.poller.stop();
  const after = prPollerHarness(before.db);
  after.github.set('o/r#7', { state: 'CLOSED' });
  after.poller.start();
  await after.poller.tick();
  expect(after.changes('s1')).toEqual([pr('closed'), pr('closed')]);
});

test('a session archived while the query is out is told nothing and owns nothing', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'MERGED' });
  h.publish('s1', 'o/r', 7);
  const poll = h.poller.tick();
  h.sessions.setArchived('s1', true);
  await poll;
  expect(h.changes('s1')).toEqual([]);
  expect(h.poller.cache.refs()).toEqual([]);
});

test('a log that refuses the row backs nothing off; the owner keeps the PR and is told next time', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'MERGED' });
  h.publish('s1', 'o/r', 7);
  h.db.exec(
    "CREATE TRIGGER refuse BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
  );
  await h.poller.tick();
  h.db.exec('DROP TRIGGER refuse');
  await h.poller.tick();
  expect(h.delays).toEqual([60_000, 60_000]);
  expect(h.changes('s1')).toEqual([pr('merged')]);
});

test('a row refused for one owner leaves the others told, and nothing is logged twice', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { checks: 'SUCCESS', state: 'MERGED' });
  h.publish('s1', 'o/r', 7);
  h.publish('s2', 'o/r', 7);
  h.db.exec(
    "CREATE TRIGGER refuse BEFORE INSERT ON events WHEN NEW.session = 's1' AND NEW.payload LIKE '%merged%' BEGIN SELECT RAISE(ABORT, 'disk full'); END",
  );
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([pr('checks_passed')]);
  expect(h.changes('s2')).toEqual([pr('checks_passed'), pr('merged')]);
  h.db.exec('DROP TRIGGER refuse');
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([pr('checks_passed'), pr('merged')]);
  expect(h.delays).toEqual([60_000, 60_000]);
});

test('a closed PR published again without a reopen is not told closed twice', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { state: 'CLOSED' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([pr('closed')]);
  expect(h.poller.cache.refs()).toEqual([]);
});

test('a session publishing a PR with a history is told its checks, not its old reviews', async () => {
  const h = prPollerHarness();
  const old = { state: 'APPROVED', author: 'x', submittedAt: '2026-12-04T19:00:00Z' };
  const fresh = { state: 'COMMENTED', author: 'y', submittedAt: '2026-12-04T20:10:00Z' };
  h.github.set('o/r#7', { checks: 'SUCCESS', reviews: [old] });
  h.publish('s2', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { checks: 'SUCCESS', reviews: [old, fresh] });
  await h.poller.tick();
  expect(h.changes('s2')).toEqual([
    pr('checks_passed'),
    { ...pr('review'), reviewState: 'COMMENTED', reviewer: 'y', reviewedAt: fresh.submittedAt },
  ]);
});

test('a table that refuses a write while pruning leaves the polls running', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.sessions.setArchived('s1', true);
  h.db.exec(
    "CREATE TRIGGER refuse BEFORE DELETE ON pr_watch BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
  );
  await h.poller.tick();
  expect(h.delays).toEqual([60_000]);
  // The owner whose row would not drop is kept, and released once the table takes the delete.
  expect(h.poller.cache.refs().flatMap((ref) => h.poller.cache.owners(ref))).toHaveLength(1);
  h.db.exec('DROP TRIGGER refuse');
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  expect(h.db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()).toEqual({ n: 0 });
});

test('a PR GitHub no longer has leaves memory even when its row will not drop', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  h.db.exec(
    "CREATE TRIGGER refuse BEFORE DELETE ON pr_watch BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
  );
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  expect(h.delays).toEqual([60_000]);
});

test('a session store error other than not found keeps the owner and its row', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  h.sessions.get = () => {
    throw new Error('database is locked');
  };
  await h.poller.tick();
  expect(h.poller.cache.refs().map((ref) => ref.number)).toEqual([7]);
  expect(h.db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()).toEqual({ n: 1 });
});

test('a halted poller still watches a PR published as the daemon winds down', () => {
  const h = prPollerHarness();
  h.poller.halt();
  h.publish('s1', 'o/r', 7);
  expect(h.db.prepare('SELECT number FROM pr_watch').all()).toEqual([{ number: 7 }]);
  h.poller.stop();
  h.publish('s2', 'o/r', 8);
  expect(h.db.prepare('SELECT number FROM pr_watch').all()).toEqual([{ number: 7 }]);
});

test('a poll in flight when the poller halts logs nothing and keeps the baseline', async () => {
  const h = prPollerHarness();
  h.poller.start();
  h.github.set('o/r#7', { checks: 'SUCCESS' });
  h.publish('s1', 'o/r', 7);
  const flight = h.poller.tick();
  h.poller.halt();
  await flight;
  expect(h.changes('s1')).toEqual([]);
  h.poller.stop();
  const after = prPollerHarness(h.db);
  after.github.set('o/r#7', { checks: 'SUCCESS' });
  after.poller.start();
  await after.poller.tick();
  expect(after.changes('s1')).toEqual([pr('checks_passed')]);
});

test('a GitHub limit named only in a REST-shaped message still waits 15 minutes', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  h.github.fail('You have exceeded a secondary rate limit');
  await h.poller.tick();
  expect(h.delays).toEqual([900_000]);
});

test('a tick while one is scheduled replaces it, so stop leaves nothing scheduled', async () => {
  const h = prPollerHarness();
  h.poller.start();
  await h.poller.tick();
  expect(h.pending()).toBe(1);
  h.poller.stop();
  expect(h.pending()).toBe(0);
});

test('a tick while one is in flight joins it; a tick after stop makes no call', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  await Promise.all([h.poller.tick(), h.poller.tick()]);
  expect(h.github.queries).toHaveLength(1);
  h.poller.stop();
  await h.poller.tick();
  expect(h.github.queries).toHaveLength(1);
  expect(h.pending()).toBe(0);
});

test('the backoff starts over once the watch list has emptied', async () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 7);
  h.github.fail('HTTP 502');
  await h.poller.tick();
  await h.poller.tick();
  h.sessions.setArchived('s1', true);
  await h.poller.tick();
  h.publish('s2', 'o/r', 7);
  await h.poller.tick();
  expect(h.delays).toEqual([120_000, 240_000, 60_000, 120_000]);
});

test('an error while watching a published PR stays out of the emitter that logged it', () => {
  const h = prPollerHarness();
  h.db.exec('DROP INDEX events_pr');
  const event = h.log.append('s1', {
    type: 'pr.published',
    payload: { provider: 'github', url: 'u', repo: 'o/r', identifier: '7', action: 'created' },
  });
  expect(() => {
    h.poller.observe(event);
  }).not.toThrow();
});
