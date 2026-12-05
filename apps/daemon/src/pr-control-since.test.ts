import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prControl } from './pr-control.ts';

// A flux_pr_wait the tool re-issued after a daemon restart (wait-again.ts) says when the first
// began (`since`), so what happened while the daemon was down still answers it (ADR 0045 § 5).

const { setup, wait, pending } = prControlRig;

// The rig's clocks start at 20:00; the first call began a minute before.
const since = Date.parse('2026-12-04T19:59:00Z');
const review = { state: 'APPROVED', author: 'rev', submittedAt: '2026-12-04T19:59:30Z' };

// The rig's log stamps events with the system clock, held here at the rig's start.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-12-04T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

test('a re-issued review wait counts a review submitted since the first call began', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { reviews: [review] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(await prControl.wait(options, wait('review', { since }))).toMatchObject({
    outcome: 'met',
  });
  // A fresh wait, or one first made after the review, measures from the review it already sees.
  expect(await pending(prControl.wait(options, wait('review')))).toBe(true);
  const later = Date.parse(review.submittedAt) + 1000;
  expect(await pending(prControl.wait(options, wait('review', { since: later })))).toBe(true);
});

test('a re-issued change wait is met by a change logged to its caller since then', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'sha2' });
  await h.poller.tick();
  expect(await prControl.wait(options, wait('change', { since }))).toMatchObject({
    outcome: 'met',
    sighting: { state: { headSha: 'sha2' } },
  });
  expect(await pending(prControl.wait(options, wait('change')))).toBe(true);
});

test('a change logged before the first call began, or about another PR, does not count', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  h.github.set('o/r#8', {});
  h.publish('s1', 'o/r', 7);
  h.publish('s1', 'o/r', 8);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'sha2' });
  h.github.set('o/r#8', { head: 'sha3' });
  await h.poller.tick();
  clock.ms += 60_000;
  vi.setSystemTime(clock.ms);
  const after = clock.ms - 30_000;
  expect(await pending(prControl.wait(options, wait('change', { since: after })))).toBe(true);
  h.github.set('o/r#8', { head: 'sha4' });
  h.clock.ms += 60_000;
  await h.poller.tick();
  expect(await pending(prControl.wait(options, wait('change', { since: after })))).toBe(true);
});

test('a since from over an hour back is held to the hour; one ahead is held to now', async () => {
  const { h, options } = setup();
  // A review from 18:30: counted from 18:00, but not from 19:00, an hour before the wait.
  const old = { ...review, submittedAt: '2026-12-04T18:30:00Z' };
  h.github.set('o/r#7', { reviews: [old] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  const hourBack = since - 2 * 60 * 60_000 + 60_000;
  expect(await pending(prControl.wait(options, wait('review', { since: hourBack })))).toBe(true);
  h.github.set('o/r#7', { reviews: [old, review] });
  await h.poller.tick();
  const ahead = since + 2 * 60 * 60_000;
  expect(await pending(prControl.wait(options, wait('review', { since: ahead })))).toBe(true);
});
