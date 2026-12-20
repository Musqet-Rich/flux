import type { PrChanged } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { PrPollerHarness } from '../test/pr-poller-harness.ts';
import { prPollerHarness } from '../test/pr-poller-harness.ts';
import { DaemonError } from './daemon-error.ts';
import { prSubscription } from './pr-subscription.ts';

// The PR subscription (ADR 0063 § 7): a session is woken by the PRs it opened or read through
// flux_pr, on a review, checks finished, a conflict, a merge or a close; never on a head alone.

const url = 'https://github.com/o/r/pull/7';
const ref = { owner: 'o', name: 'r', number: 7 };
const review = { state: 'APPROVED', author: 'octo', submittedAt: '2026-12-04T20:05:00Z' };

const changed = (change: string, extra: Partial<PrChanged> = {}): PrChanged => ({
  repo: 'o/r',
  number: 7,
  url,
  change,
  headSha: 'a1b2c3d4e5',
  ...extra,
});

// The wake texts each session was sent, in order.
const wakes = (h: PrPollerHarness, session: string): string[] =>
  h.told.flatMap(([s, changes]) => {
    const text = s === session ? prSubscription.text(changes) : null;
    return text === null ? [] : [text];
  });

test('the text names the PR, each waking change in order and where to read more', () => {
  const text = prSubscription.text([
    changed('head'),
    changed('checks_failed', { failedChecks: ['lint', 'e2e'] }),
    changed('review', { reviewState: 'CHANGES_REQUESTED', reviewer: 'octo' }),
    changed('conflict'),
  ]);
  expect(text).toBe(
    'PR o/r#7 changed: checks failed on a1b2c3d (lint, e2e); changes requested by octo; merge ' +
      `conflict with its base. Call flux_pr for its full state. (${url})`,
  );
});

test('a merge or close says the subscription ended', () => {
  expect(prSubscription.text([changed('merged')])).toBe(
    `PR o/r#7 changed: merged. You are no longer subscribed to it. (${url})`,
  );
  expect(prSubscription.text([changed('closed')])).toContain('closed without merging');
});

test('a head alone, or nothing, wakes no one', () => {
  expect(prSubscription.text([changed('head')])).toBeNull();
  expect(prSubscription.text([])).toBeNull();
});

test('opening a PR subscribes: review, checks, conflict and merge each wake its owner once', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1', checks: 'PENDING' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS' });
  await h.poller.tick();
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', reviews: [review] });
  await h.poller.tick();
  await h.poller.tick();
  h.github.set('o/r#7', {
    head: 'a1',
    checks: 'SUCCESS',
    reviews: [review],
    mergeable: 'CONFLICTING',
  });
  await h.poller.tick();
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', reviews: [review], state: 'MERGED' });
  await h.poller.tick();
  await h.poller.tick();
  const woke = wakes(h, 's1');
  expect(woke).toHaveLength(4);
  expect(woke[0]).toContain('checks passed on a1');
  expect(woke[1]).toContain('approved by octo');
  expect(woke[2]).toContain('merge conflict');
  expect(woke[3]).toContain('merged');
});

test('a head push alone does not wake; its checks finishing does', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'b2', checks: 'PENDING' });
  await h.poller.tick();
  expect(h.changes('s1')).toEqual([changed('head', { headSha: 'b2' })]);
  expect(wakes(h, 's1')).toEqual([]);
  h.github.set('o/r#7', { head: 'b2', checks: 'FAILURE', failed: ['e2e'] });
  await h.poller.tick();
  expect(wakes(h, 's1')).toEqual([
    `PR o/r#7 changed: checks failed on b2 (e2e). Call flux_pr for its full state. (${url})`,
  ]);
});

test('reading a PR through flux_pr subscribes the reader too', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1' });
  h.poller.watch('s2', ref);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'a1', reviews: [review] });
  await h.poller.tick();
  expect(wakes(h, 's2')).toEqual([
    `PR o/r#7 changed: approved by octo. Call flux_pr for its full state. (${url})`,
  ]);
});

test('an archived owner is not woken, and the other owner still is', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1' });
  h.publish('s1', 'o/r', 7);
  h.poller.watch('s2', ref);
  await h.poller.tick();
  h.sessions.setArchived('s1', true);
  h.github.set('o/r#7', { head: 'a1', reviews: [review] });
  await h.poller.tick();
  expect(wakes(h, 's1')).toEqual([]);
  expect(wakes(h, 's2')).toHaveLength(1);
});

test('a restart keeps the subscription: a review while the daemon was down wakes after it', async () => {
  const first = prPollerHarness();
  first.poller.start();
  first.github.set('o/r#7', { head: 'a1' });
  first.publish('s1', 'o/r', 7);
  first.poller.watch('s2', ref);
  await first.poller.tick();
  first.poller.stop();
  const again = prPollerHarness(first.db);
  again.github.set('o/r#7', { head: 'a1', reviews: [review] });
  again.poller.start();
  await again.poller.tick();
  expect(wakes(again, 's1')).toHaveLength(1);
  expect(wakes(again, 's2')).toHaveLength(1);
});

test('a halted poller wakes no one', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'a1', reviews: [review] });
  const poll = h.poller.tick();
  h.poller.halt();
  await poll;
  expect(h.told).toEqual([]);
});

test('a reader is not woken by checks or a conflict that were there when it read', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', mergeable: 'CONFLICTING' });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.poller.watch('s2', ref);
  await h.poller.tick();
  expect(wakes(h, 's2')).toEqual([]);
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', reviews: [review] });
  await h.poller.tick();
  expect(wakes(h, 's2')).toEqual([
    `PR o/r#7 changed: approved by octo. Call flux_pr for its full state. (${url})`,
  ]);
});

test('a reader asking before any read is told a review since and the merge, not the checks', async () => {
  const h = prPollerHarness();
  h.github.set('o/r#7', { head: 'a1', checks: 'SUCCESS', mergeable: 'CONFLICTING' });
  h.poller.watch('s2', ref);
  await h.poller.tick();
  expect(h.changes('s2')).toEqual([]);
  const late = prPollerHarness();
  late.poller.watch('s2', ref);
  late.github.set('o/r#7', { state: 'MERGED', head: 'a1', checks: 'SUCCESS', reviews: [review] });
  await late.poller.tick();
  expect(wakes(late, 's2')).toEqual([
    `PR o/r#7 changed: approved by octo; merged. You are no longer subscribed to it. (${url})`,
  ]);
});

const sink = (sent: string[], fail?: Error) => (session: string) => {
  sent.push(session);
  return fail === undefined ? Promise.resolve() : Promise.reject(fail);
};

test('the waker sends through its sink once connected, and nothing that does not wake', () => {
  const waker = prSubscription.waker();
  waker.told('s1', [changed('merged')]);
  const sent: string[] = [];
  waker.connect(sink(sent));
  waker.told('s1', [changed('head')]);
  waker.told('s1', [changed('merged')]);
  expect(sent).toEqual(['s1']);
});

test('the waker swallows a deleted session and logs any other failed send', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const waker = prSubscription.waker();
  waker.connect(sink([], new DaemonError('not_found', 'no such session')));
  waker.told('gone', [changed('merged')]);
  waker.connect(sink([], new Error('pipe closed')));
  waker.told('s1', [changed('merged')]);
  await vi.waitFor(() => {
    expect(error).toHaveBeenCalledWith(expect.stringContaining('PR wake not sent'));
  });
  expect(error).toHaveBeenCalledTimes(1);
  error.mockRestore();
});
