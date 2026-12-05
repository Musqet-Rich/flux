import { expect, test } from 'vitest';

import { prPollerHarness } from '../test/pr-poller-harness.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prWatchStore } from './pr-watch-store.ts';

// How long a PR stays watched (ADR 0045, follow-up): a session that only asked about it lets go
// of it a day after it last asked, and owns at most 20 such PRs; one that published it keeps it
// until it merges or closes.

const day = 24 * 60 * 60_000;
const ref = (number: number) => ({ owner: 'o', name: 'r', number });
const owners = (h: ReturnType<typeof prPollerHarness>, number: number) =>
  h.poller.cache.owners(ref(number)).map(([session]) => session);

test('a PR only asked about is let go of a day after the last ask; asking again resets it', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.poller.watch('s1', ref(7));
  h.clock.ms += day - 60_000;
  h.poller.watch('s1', ref(7));
  h.clock.ms += day - 60_000;
  await h.poller.tick();
  expect(owners(h, 7)).toEqual(['s1']);
  h.clock.ms += 120_000;
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  // The last read outlives the watch, for a wait still reading it.
  expect(h.poller.known(ref(7))?.state?.state).toBe('OPEN');
});

test('a PR the session published is never let go of for not being asked about', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.github.set('o/r#8', {});
  h.publish('s1', 'o/r', 7);
  h.poller.watch('s1', ref(7));
  // Asked first, then published: kept from then on.
  h.poller.watch('s1', ref(8));
  h.publish('s1', 'o/r', 8);
  h.clock.ms += 2 * day;
  await h.poller.tick();
  expect([owners(h, 7), owners(h, 8)]).toEqual([['s1'], ['s1']]);
});

test('one owner letting go leaves the PR watched for the others', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.publish('s2', 'o/r', 7);
  h.poller.watch('s1', ref(7));
  h.clock.ms += 2 * day;
  await h.poller.tick();
  expect(owners(h, 7)).toEqual(['s2']);
});

test('past 20 PRs asked about, the one asked about least lately goes; published ones do not count', () => {
  const h = prPollerHarness();
  h.publish('s1', 'o/r', 100);
  for (let n = 1; n <= 20; n += 1) {
    h.poller.watch('s1', ref(n));
    h.clock.ms += 1000;
  }
  // Asked again, so no longer the least lately.
  h.poller.watch('s1', ref(1));
  h.poller.watch('s2', ref(2));
  h.poller.watch('s1', ref(21));
  expect(owners(h, 2)).toEqual(['s2']);
  expect([owners(h, 1), owners(h, 21), owners(h, 100)]).toEqual([['s1'], ['s1'], ['s1']]);
  expect(h.poller.cache.refs()).toHaveLength(22);
});

test('a PR with a pending background wait is neither let go of for age nor trimmed', async () => {
  const waits = new Set(['s1 1']);
  const h = prPollerHarness(undefined, (session, pr) =>
    waits.has(`${session} ${String(pr.number)}`),
  );
  for (let n = 1; n <= 21; n += 1) {
    h.github.set(`o/r#${String(n)}`, {});
    h.poller.watch('s1', ref(n));
    h.clock.ms += 1000;
  }
  expect([owners(h, 1), owners(h, 2), owners(h, 21)]).toEqual([['s1'], ['s1'], ['s1']]);
  h.clock.ms += day;
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([ref(1)]);
});

test('a pinned PR asked about now takes no slot of the 20', () => {
  const waits = new Set(['s1 21']);
  const h = prPollerHarness(undefined, (session, pr) =>
    waits.has(`${session} ${String(pr.number)}`),
  );
  for (let n = 1; n <= 21; n += 1) {
    h.poller.watch('s1', ref(n));
    h.clock.ms += 1000;
  }
  h.poller.watch('s1', ref(21));
  expect(h.poller.cache.refs()).toHaveLength(21);
});

test('asked in the same instant as others, the PR asked about now is the one kept', () => {
  const h = prPollerHarness();
  for (let n = 1; n <= 21; n += 1) h.poller.watch('s1', ref(n));
  expect(owners(h, 21)).toEqual(['s1']);
  expect(owners(h, 1)).toEqual([]);
});

test('when it was last asked about survives a restart', async () => {
  const first = prPollerHarness();
  first.github.set('o/r#7', {});
  first.poller.start();
  first.poller.watch('s1', ref(7));
  const again = prPollerHarness(first.db);
  again.github.set('o/r#7', {});
  again.poller.start();
  again.clock.ms += day + 1;
  await again.poller.tick();
  expect(again.poller.cache.refs()).toEqual([]);
  expect(again.db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()?.['n']).toBe(0);
});

test('a PR only asked about is let go of when it closes, the close told once', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', {});
  h.poller.watch('s1', ref(7));
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'CLOSED' });
  await h.poller.tick();
  await h.poller.tick();
  expect(h.changes('s1')).toMatchObject([{ change: 'closed' }]);
  expect(h.poller.cache.refs()).toEqual([]);
  expect(h.db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()?.['n']).toBe(0);
});

test('a closed row a start finds is let go of on its first poll, the close not told again', async () => {
  const first = prPollerHarness();
  first.poller.start();
  const closed = { ...prPollerBaseline.empty(), headSha: 'sha1', closed: true };
  prWatchStore(first.db).put('s1', ref(7), closed, null);
  const again = prPollerHarness(first.db);
  again.github.set('o/r#7', { state: 'CLOSED' });
  again.poller.start();
  expect(owners(again, 7)).toEqual(['s1']);
  await again.poller.tick();
  expect(again.changes('s1')).toEqual([]);
  expect(again.poller.cache.refs()).toEqual([]);
});

test('a rollup for another commit than the head tells no verdict until it is for the head', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'new', checks: 'SUCCESS', passed: ['ci'], rollupFor: 'old' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([]);
  expect(h.poller.cache.state(ref(7))?.checks).toEqual({ state: 'PENDING', runs: [] });
  h.github.set('o/r#7', { head: 'new', checks: 'SUCCESS', passed: ['ci'] });
  await h.poller.tick();
  expect(h.changes('s1')).toMatchObject([{ change: 'checks_passed', headSha: 'new' }]);
});
