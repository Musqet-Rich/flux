import { expect, test, vi } from 'vitest';

import { prPollerHarness } from '../../test/pr-poller-harness.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { reuseOps } from './reuse-ops.ts';

// A fresh send's PR check over the real poller (ADR 0063 § 13.4), GitHub faked at the `gh`
// boundary: a poll's read is up to a minute old, so GitHub is asked again before a PR refuses the
// send. The worktree is this directory, so it is on disk.

const record = { session: 's1', worktree: import.meta.dirname } as SessionRecord;
const key = 'o/r#7';
const ref = { owner: 'o', name: 'r', number: 7 };

interface Setup {
  files?: number;
  recheckMs?: number;
  // Changes a turn leaves while the check is out.
  leaves?: number;
}

const setup = async (options: Setup = {}) => {
  const h = prPollerHarness();
  h.github.set(key, {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  const counts = [options.files ?? 0, options.leaves ?? 0];
  const files = () =>
    Array.from({ length: counts.shift() ?? 0 }, () => ({ path: 'f', status: 'M' }));
  const ops = reuseOps({
    git: () => ({ status: () => Promise.resolve(files() as never) }),
    log: h.log,
    prPoller: h.poller,
    ...(options.recheckMs === undefined ? {} : { recheckMs: options.recheckMs }),
  });
  // As the gate does (reuse-gate.ts): the Builder is told what was found unless it is cleared.
  const check = async (refused = false) => {
    const { causes, wake } = await ops.unfinished(record, 's2', refused);
    if (causes.length > 0) wake();
    return causes;
  };
  return { h, check, ops };
};

test('a PR merged since the last poll clears the send; the merge is logged but wakes no Builder', async () => {
  const { h, check } = await setup();
  h.poller.watch('s2', ref);
  h.github.set(key, { state: 'MERGED' });
  await expect(check()).resolves.toEqual([]);
  expect(h.changes('s1')).toMatchObject([{ change: 'merged' }]);
  // The other session watching it is told as by a poll.
  expect(h.told.map(([session]) => session)).toEqual(['s2']);
  await h.poller.tick();
  expect(h.told).toHaveLength(1);
  // The refresh scheduled nothing of its own.
  expect(h.delays).toEqual([60_000, 60_000]);
});

test('a PR GitHub says is still open refuses, and the Builder is woken for what the read found', async () => {
  const { h, check } = await setup();
  h.publish('s1', 'o/r', 8);
  h.github.set('o/r#8', { state: 'MERGED' });
  await expect(check()).resolves.toEqual(['it published 1 open PR: o/r#7']);
  expect(h.told).toMatchObject([['s1', [{ change: 'merged', number: 8 }]]]);
});

test('GitHub failing refuses, saying the state could not be checked and when it was last read', async () => {
  const { h, check } = await setup();
  h.github.fail('gh: no network\nmore');
  await expect(check()).resolves.toEqual([
    'it published 1 PR whose state could not be checked with GitHub (gh: no network): o/r#7 (last read open at 2026-12-04T20:00:00.000Z)',
  ]);
  // Not a failed poll: the next one is not put off.
  h.github.fail(null);
  await h.poller.tick();
  expect(h.delays).toEqual([60_000, 60_000]);
});

test('GitHub too slow refuses, and an answer after that wakes the Builder as a poll would', async () => {
  const { h, check } = await setup({ recheckMs: 5 });
  h.github.set(key, { state: 'MERGED' });
  const answer = h.github.stall();
  await expect(check()).resolves.toEqual([
    expect.stringContaining('could not be checked with GitHub (no answer in 0.005 s): o/r#7'),
  ]);
  expect(h.told).toEqual([]);
  answer();
  await h.poller.tick();
  expect(h.told).toMatchObject([['s1', [{ change: 'merged' }]]]);
});

test('GitHub is not asked when the send is refused anyway', async () => {
  const dirty = await setup({ files: 1 });
  await expect(dirty.check()).resolves.toHaveLength(2);
  const busy = await setup();
  await expect(busy.check(true)).resolves.toEqual(['it published 1 open PR: o/r#7']);
  expect(dirty.h.github.queries).toHaveLength(1);
  expect(busy.h.github.queries).toHaveLength(1);
});

test('an archived Builder’s PR, no longer polled, is read at once; open, it is watched for the caller', async () => {
  const { h, check } = await setup();
  h.sessions.setArchived('s1', true);
  await h.poller.tick();
  expect(h.poller.cache.refs()).toEqual([]);
  await expect(check()).resolves.toEqual(['it published 1 open PR: o/r#7']);
  expect(h.poller.cache.owners(ref).map(([session]) => session)).toEqual(['s2']);
  h.github.set(key, { state: 'MERGED' });
  await expect(check()).resolves.toEqual([]);
});

test('a PR GitHub now refuses to show is named as that, not as open', async () => {
  const { h, check } = await setup();
  h.github.forbid(key);
  await expect(check()).resolves.toEqual([
    'it published 1 PR GitHub will not show this box, so not confirmed merged or closed: o/r#7',
  ]);
});

test('an archived Builder revived and cleared over its merge is not woken by the next poll', async () => {
  const { h, check, ops } = await setup();
  h.sessions.setArchived('s1', true);
  await h.poller.tick();
  h.github.set(key, { state: 'MERGED' });
  await expect(check()).resolves.toEqual([]);
  // The revive watches its PRs again (session-lifecycle.ts).
  h.sessions.setArchived('s1', false);
  for (const event of h.log.prHistory('s1')) h.poller.observe(event);
  const wake = ops.settlePrs('s1');
  await h.poller.tick();
  expect(h.told).toEqual([]);
  expect(h.changes('s1')).toMatchObject([{ change: 'merged' }]);
  // The clear failed after all.
  wake();
  expect(h.told).toMatchObject([['s1', [{ change: 'merged' }]]]);
});

test('checks asked for while a read is out share the next read, each keeping its own news', async () => {
  const { h } = await setup();
  h.publish('s2', 'o/r', 8);
  h.github.set('o/r#8', { state: 'MERGED' });
  const answer = h.github.stall();
  const first = h.poller.refresh([ref], 's1');
  const eight = { ...ref, number: 8 };
  const rest = [h.poller.refresh([eight], 's2'), h.poller.refresh([ref], 's1')];
  answer();
  await first;
  const [second] = await Promise.all(rest);
  expect(h.github.queries).toHaveLength(3);
  expect(h.told).toEqual([]);
  second?.wake();
  expect(h.told).toMatchObject([['s2', [{ change: 'merged', number: 8 }]]]);
});

test('a daemon that starts stopping during the read refuses the send', async () => {
  const { h, check } = await setup();
  h.github.set(key, { state: 'MERGED' });
  const answer = h.github.stall();
  const causes = check();
  await vi.waitFor(() => {
    expect(h.github.queries).toHaveLength(2);
  });
  h.poller.halt();
  answer();
  await expect(causes).resolves.toEqual([expect.stringContaining('the daemon is stopping')]);
});

test('a PR GitHub would not show is asked about again, so restored access clears the send', async () => {
  const { h, check } = await setup();
  h.sessions.setArchived('s1', true);
  h.github.forbid(key);
  await expect(check()).resolves.toHaveLength(1);
  h.github.set(key, { state: 'MERGED' });
  await expect(check()).resolves.toEqual([]);
});

test('work a short turn left while GitHub was asked refuses the send', async () => {
  const dirty = await setup({ leaves: 1 });
  dirty.h.github.set(key, { state: 'MERGED' });
  await expect(dirty.check()).resolves.toEqual(['its worktree has 1 uncommitted change']);
  expect(dirty.h.told).toMatchObject([['s1', [{ change: 'merged' }]]]);
  const { h, check } = await setup();
  h.github.set(key, { state: 'MERGED' });
  const answer = h.github.stall();
  const causes = check();
  await vi.waitFor(() => {
    expect(h.github.queries).toHaveLength(2);
  });
  h.publish('s1', 'o/r', 8);
  answer();
  await expect(causes).resolves.toEqual([
    'it published 1 PR not yet confirmed merged or closed: o/r#8',
  ]);
});

test('a refresh waits for the poll in flight, and is refused once the poller has halted', async () => {
  const { h } = await setup();
  const answer = h.github.stall();
  const poll = h.poller.tick();
  const refresh = h.poller.refresh([ref], 's1');
  await Promise.resolve();
  expect(h.github.queries).toHaveLength(2);
  answer();
  await Promise.all([poll, refresh]);
  expect(h.github.queries).toHaveLength(3);
  h.poller.halt();
  await expect(h.poller.refresh([ref], 's1')).rejects.toThrow(/stopping/u);
});
