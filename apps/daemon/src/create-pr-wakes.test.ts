import type { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test, vi } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prPollerHarness } from '../test/pr-poller-harness.ts';
import { prWakesRig } from '../test/pr-wakes-rig.ts';
import { DaemonError } from './daemon-error.ts';

// The background flux_pr_wait's daemon side (ADR 0058) over the real poller, log and store, GitHub
// faked at the `gh` boundary: a test polls by calling `tick`, and reads what the session was sent.

const { wait, settle } = prControlRig;

afterEach(() => {
  vi.restoreAllMocks();
});

// `send` answers each write; by default it lands.
const rig = (existing?: DatabaseSync, send?: () => Promise<void>) => {
  const h = prPollerHarness(existing);
  return { h, ...prWakesRig(h, send) };
};

// One poll, and the wait's answer carried through to the send.
const poll = async (r: ReturnType<typeof rig>): Promise<void> => {
  await settle();
  await r.h.poller.tick();
  await settle();
};

test('a background wait answers at once, and its end is sent as the blocking call would say it', async () => {
  const r = rig();
  r.h.github.set('o/r#7', { checks: 'PENDING', running: ['test'] });
  expect(r.wakes.start(wait('checks'))).toEqual({
    repo: 'o/r',
    number: 7,
    until: 'checks',
    deadline: '2026-12-04T21:00:00.000Z',
    replaced: false,
  });
  expect(r.store.of('s1')).toMatchObject([{ until: 'checks', started: r.h.clock.ms }]);
  await poll(r);
  expect(r.sent).toEqual([]);
  r.h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  await poll(r);
  expect(r.sent).toEqual([['s1', expect.stringContaining('o/r#7 is OPEN')]]);
  expect(r.heads()).toEqual([
    'Background wait on o/r#7 ended: Done waiting: every check on the head has finished.',
  ]);
  expect(r.store.of('s1')).toEqual([]);
  expect(r.changes.n).toBe(2);
});

test('asking again for the same PR replaces the pending wait: the latest wins', async () => {
  const r = rig();
  r.h.github.set('o/r#7', { checks: 'PENDING', running: ['test'] });
  r.wakes.start(wait('checks'));
  await poll(r);
  expect(r.wakes.start(wait('merged', { timeoutMs: 5 * 60_000 }))).toMatchObject({
    until: 'merged',
    deadline: '2026-12-04T20:05:00.000Z',
    replaced: true,
  });
  r.h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  await poll(r);
  expect(r.sent).toEqual([]);
  expect(r.store.of('s1').map((w) => w.until)).toEqual(['merged']);
  r.h.github.set('o/r#7', { state: 'MERGED', checks: 'SUCCESS', passed: ['test'] });
  await poll(r);
  expect(r.heads()).toEqual(['Background wait on o/r#7 ended: Done waiting: it merged.']);
});

test('a session holds at most 10 pending waits, each for a day at most, an hour by default', () => {
  const r = rig();
  for (let number = 1; number <= 10; number += 1) r.wakes.start({ ...wait('merged'), number });
  expect(() => r.wakes.start({ ...wait('merged'), number: 11 })).toThrow(
    'this session already has 10 background PR waits pending',
  );
  expect(r.wakes.start({ ...wait('merged'), session: 's2', number: 11 })).toMatchObject({
    deadline: '2026-12-04T21:00:00.000Z',
  });
  const day = { ...wait('merged', { timeoutMs: 48 * 60 * 60_000 }), number: 3 };
  expect(r.wakes.start(day)).toMatchObject({
    deadline: '2026-12-05T20:00:00.000Z',
    replaced: true,
  });
  expect(r.store.of('s1').map((w) => w.ref.number)).toEqual([1, 2, 4, 5, 6, 7, 8, 9, 10, 3]);
  r.wakes.stop();
});

test('a wait that runs out of time says so', async () => {
  const r = rig();
  r.h.github.set('o/r#7', {});
  r.wakes.start(wait('review', { timeoutMs: 2 * 60_000 }));
  await poll(r);
  r.h.clock.ms += 2 * 60_000;
  await poll(r);
  expect(r.heads()).toEqual([
    'Background wait on o/r#7 ended: Stopped waiting: the time ran out before a new review came in.',
  ]);
});

test('a background wait outlasts the blocking hour, up to its own deadline', async () => {
  const r = rig();
  r.h.github.set('o/r#7', {});
  r.wakes.start(wait('review', { timeoutMs: 2 * 60 * 60_000 }));
  await poll(r);
  r.h.clock.ms += 61 * 60_000;
  await poll(r);
  expect(r.sent).toEqual([]);
  r.h.clock.ms += 59 * 60_000;
  await poll(r);
  expect(r.heads()).toEqual([
    'Background wait on o/r#7 ended: Stopped waiting: the time ran out before a new review came in.',
  ]);
});

test('a stop keeps the wait and says nothing; the next start runs it again, one look if late', async () => {
  const first = rig();
  first.h.github.set('o/r#7', {});
  first.wakes.start(wait('merged', { timeoutMs: 10 * 60_000 }));
  await poll(first);
  first.wakes.stop();
  await settle();
  expect(first.sent).toEqual([]);
  expect(first.store.of('s1')).toHaveLength(1);
  // The daemon is back an hour later, the deadline long gone, and the PR merged meanwhile.
  const next = rig(first.h.db);
  next.h.clock.ms += 60 * 60_000;
  next.h.github.set('o/r#7', { state: 'MERGED' });
  next.wakes.resume();
  await poll(next);
  expect(next.heads()).toEqual(['Background wait on o/r#7 ended: Done waiting: it merged.']);
  expect(next.store.all()).toEqual([]);
});

// § 4: a kept wait runs again with `since`, so a review submitted while the daemon was down counts:
// by its time (pr-wait-since.ts `before`) and by the `pr.changed` the new daemon's first poll logs
// against the kept baseline. Without `since` neither counts, the first read being the baseline.
test('a review submitted while the daemon was down ends a kept review wait', async () => {
  const first = rig();
  first.h.github.set('o/r#7', {});
  first.wakes.start(wait('review'));
  await poll(first);
  first.wakes.stop();
  const next = rig(first.h.db);
  next.h.clock.ms += 10 * 60_000;
  const submittedAt = new Date(next.h.clock.ms - 5 * 60_000).toISOString();
  next.h.github.set('o/r#7', { reviews: [{ state: 'APPROVED', author: 'rich', submittedAt }] });
  next.wakes.resume();
  await poll(next);
  expect(next.heads()).toEqual([
    'Background wait on o/r#7 ended: Done waiting: a new review came in.',
  ]);
  expect(next.store.all()).toEqual([]);
});

test('a send that fails is logged and the wait dropped; a deleted session is skipped quietly', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing = rig(undefined, () => Promise.reject(new DaemonError('internal', 'no agent')));
  const deleted = rig(undefined, () => Promise.reject(new DaemonError('not_found', 'no s1')));
  const ended = async (r: ReturnType<typeof rig>): Promise<unknown[]> => {
    r.h.github.set('o/r#7', { state: 'MERGED' });
    r.wakes.start(wait('merged'));
    await poll(r);
    return r.store.all();
  };
  expect(await Promise.all([ended(failing), ended(deleted)])).toEqual([[], []]);
  await settle();
  expect(logged.mock.calls).toEqual([
    ['flux daemon: session s1: background PR wait not sent: DaemonError: no agent'],
  ]);
});

test('a row that cannot be dropped is logged, and the session is told all the same', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const r = rig();
  vi.spyOn(r.store, 'drop').mockImplementation(() => {
    throw new Error('disk full');
  });
  r.h.github.set('o/r#7', { state: 'MERGED' });
  r.wakes.start(wait('merged'));
  await poll(r);
  expect(r.heads()).toEqual([expect.stringContaining('Background wait on o/r#7 ended:')]);
  expect(logged.mock.calls).toEqual([
    ['flux daemon: session s1: background PR wait not cleared: Error: disk full'],
  ]);
  expect(r.store.of('s1')).toHaveLength(1);
});
