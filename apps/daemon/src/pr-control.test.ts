import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'vitest';

import type { PrPollerHarness } from '../test/pr-poller-harness.ts';
import { prPollerHarness } from '../test/pr-poller-harness.ts';
import type { PrControlOptions } from './pr-control.ts';
import { prControl } from './pr-control.ts';

// The PR tools' daemon side (ADR 0045) over the real poller, log and session store, GitHub faked
// at the `gh` boundary: a test polls by calling `tick`, as the poller's timer would.

// The harness's poller reads at this time; the tools' clock starts there too.
const start = Date.parse('2026-12-04T20:00:00Z');

const setup = (): { h: PrPollerHarness; options: PrControlOptions; clock: { ms: number } } => {
  const h = prPollerHarness();
  const clock = { ms: start };
  return { h, options: { prPoller: h.poller, log: h.log, now: () => clock.ms }, clock };
};

const status = { type: 'pr.status', session: 's1', repo: 'o/r', number: 7 } as const;
const wait = (until: 'checks' | 'review' | 'clean' | 'merged' | 'change', more = {}) => ({
  ...status,
  type: 'pr.wait' as const,
  until,
  ...more,
});

// Lets a waiting call reach its next `polled` after a tick.
const settle = (): Promise<void> => setImmediate();

const pending = async (promise: Promise<unknown>): Promise<boolean> => {
  const marker = Symbol('pending');
  await settle();
  return (await Promise.race([promise, Promise.resolve(marker)])) === marker;
};

test('the guard takes both verbs in their shapes and nothing else', () => {
  expect(prControl.is(status)).toBe(true);
  expect(prControl.is(wait('checks', { sha: 'ABC1234', timeoutMs: 5 }))).toBe(true);
  expect(prControl.is({ ...status, number: 0 })).toBe(false);
  expect(prControl.is({ ...status, repo: '' })).toBe(false);
  expect(prControl.is({ ...status, session: '' })).toBe(false);
  expect(prControl.is(wait('checks', { sha: 'not-a-sha' }))).toBe(false);
  expect(prControl.is(wait('checks', { timeoutMs: 0 }))).toBe(false);
  expect(prControl.is({ ...wait('checks'), until: 'never' })).toBe(false);
  expect(prControl.is({ type: 'notify', session: 's1' })).toBe(false);
});

test('a status watches the PR and, not yet read, answers after the next poll', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { checks: 'PENDING', running: ['test'] });
  const asked = prControl.status(options, status);
  expect(h.poller.cache.owners({ owner: 'o', name: 'r', number: 7 }).map(([s]) => s)).toEqual([
    's1',
  ]);
  expect(await pending(asked)).toBe(true);
  await h.poller.tick();
  const answer = await asked;
  expect(answer).toMatchObject({ repo: 'o/r', number: 7, outcome: 'known' });
  expect(answer.sighting?.at).toBe('2026-12-04T20:00:00.000Z');
  expect(answer.sighting?.state?.checks.runs).toEqual([{ name: 'test', conclusion: null }]);
  // Read now, a second status answers from memory with no call to GitHub.
  expect(await prControl.status(options, { ...status, session: 's2' })).toMatchObject({
    outcome: 'known',
  });
  expect(h.github.queries).toHaveLength(1);
});

test('a status of a PR GitHub does not have says so, and it leaves the list', async () => {
  const { h, options } = setup();
  const asked = prControl.status(options, status);
  await settle();
  await h.poller.tick();
  expect(await asked).toMatchObject({ outcome: 'gone', sighting: { state: null } });
  expect(h.poller.cache.refs()).toEqual([]);
});

test('a status while GitHub fails waits poll after poll, then answers pending', async () => {
  const { h, options, clock } = setup();
  h.github.fail('boom');
  const asked = prControl.status(options, status);
  await settle();
  await h.poller.tick();
  expect(await pending(asked)).toBe(true);
  clock.ms += 91_000;
  await h.poller.tick();
  expect(await asked).toEqual({ repo: 'o/r', number: 7, outcome: 'pending', sighting: null });
});

test('a poll already running when the PR joined does not answer a status: the next one does', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  h.github.set('o/r#8', {});
  h.publish('s1', 'o/r', 8);
  const running = h.poller.tick();
  const asked = prControl.status(options, status);
  await running;
  expect(await pending(asked)).toBe(true);
  await h.poller.tick();
  expect(await asked).toMatchObject({ outcome: 'known' });
});

test('an old sighting is read again first; one still old says it is stale', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  clock.ms += 10 * 60_000;
  const asked = prControl.status(options, status);
  expect(await pending(asked)).toBe(true);
  // The harness's poller still stamps its reads at the start: they stay old.
  await h.poller.tick();
  expect(await pending(asked)).toBe(true);
  clock.ms += 91_000;
  await h.poller.tick();
  expect(await asked).toMatchObject({ outcome: 'stale', sighting: { state: { state: 'OPEN' } } });
});

test('a fresh sighting that settles the PR answers without watching it', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { state: 'MERGED' });
  h.publish('s2', 'o/r', 7);
  await h.poller.tick();
  expect(await prControl.status(options, status)).toMatchObject({ outcome: 'known' });
  expect(await prControl.wait(options, wait('checks'))).toMatchObject({ outcome: 'ended' });
  expect(h.poller.cache.refs()).toEqual([]);
  expect(h.changes('s1')).toEqual([]);
});

test("a PR the session's log says merged is not polled again and is answered from the log", async () => {
  const { h, options } = setup();
  const url = 'https://github.com/o/r/pull/7';
  const payload = { repo: 'o/r', number: 7, url, change: 'merged', headSha: 'sha1' };
  h.log.append('s1', { type: 'pr.changed', payload });
  expect(await prControl.status(options, status)).toMatchObject({ outcome: 'told' });
  expect(await prControl.wait(options, wait('merged'))).toMatchObject({ outcome: 'told' });
  expect(h.poller.cache.refs()).toEqual([]);
});

test('a reference that is not a GitHub PR is refused', async () => {
  const { options } = setup();
  await expect(prControl.status(options, { ...status, repo: 'not/a/repo' })).rejects.toThrow(
    'not a GitHub pull request',
  );
  await expect(prControl.wait(options, { ...wait('checks'), repo: 'x y/z' })).rejects.toThrow(
    'not a GitHub pull request',
  );
});

test('a checks wait answers once every check on the head has finished', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { checks: 'PENDING', running: ['test'] });
  const waiting = prControl.wait(options, wait('checks'));
  await settle();
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.set('o/r#7', { checks: 'FAILURE', failed: ['test'] });
  await h.poller.tick();
  const answer = await waiting;
  expect(answer.outcome).toBe('met');
  expect(answer.sighting?.state?.checks.state).toBe('FAILURE');
});

test('a wait already answered when it is made returns at once', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  expect(await prControl.wait(options, wait('checks'))).toMatchObject({ outcome: 'met' });
});

test('a change wait measures from the first state read, not from nothing', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('change'));
  await settle();
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.set('o/r#7', { head: 'sha2' });
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met', sighting: { state: { headSha: 'sha2' } } });
});

test('a merge answers a merged wait, though the poll also takes the PR off the list', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('merged'));
  await settle();
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'MERGED' });
  await settle();
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met', sighting: { state: { state: 'MERGED' } } });
  expect(h.poller.cache.refs()).toEqual([]);
});

test('GitHub refusing to say ends a wait as refused, and the PR stays watched', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('review'));
  await settle();
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.forbid('o/r#7');
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'refused', sighting: { refused: 'FORBIDDEN' } });
  // Asked about while refused, s2 is watched too: it is asked about whatever s1 does.
  const asked = prControl.status(options, { ...status, session: 's2' });
  expect(await asked).toMatchObject({ outcome: 'refused' });
  // FORBIDDEN keeps it watched (ADR 0045 § 7); only NOT_FOUND makes it gone.
  const owners = h.poller.cache.owners({ owner: 'o', name: 'r', number: 7 });
  expect(owners.map(([s]) => s)).toEqual(['s1', 's2']);
});

test('a PR that disappears ends a wait as gone; one no longer watched ends with what was read', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('review'));
  const missing = prControl.wait(options, { ...wait('review'), number: 9 });
  await settle();
  await h.poller.tick();
  expect(await missing).toMatchObject({ outcome: 'gone', number: 9 });
  h.sessions.setArchived('s1', true);
  await h.poller.tick();
  // Its owner archived, nothing will read it again: the wait ends with the last state read.
  expect(await waiting).toMatchObject({
    outcome: 'unwatched',
    sighting: { state: { state: 'OPEN' } },
  });
});

test('a wait runs out at its timeout with the last state read', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('merged', { timeoutMs: 60_000 }));
  await settle();
  clock.ms += 61_000;
  await h.poller.tick();
  expect(await waiting).toMatchObject({
    outcome: 'timeout',
    sighting: { state: { state: 'OPEN' } },
  });
});

test('a wait the real timer ends answers timeout; one never read says nothing more', async () => {
  const { options } = setup();
  expect(await prControl.wait(options, wait('merged', { timeoutMs: 1 }))).toEqual({
    repo: 'o/r',
    number: 7,
    outcome: 'timeout',
    sighting: null,
  });
});

test('a caller that goes away ends its wait', async () => {
  const { options } = setup();
  const gone = new AbortController();
  const waiting = prControl.wait(options, wait('merged'), gone.signal);
  gone.abort();
  expect(await waiting).toMatchObject({ outcome: 'timeout' });
  const status2 = prControl.status(options, { ...status, number: 8 }, AbortSignal.abort());
  expect(await status2).toMatchObject({ outcome: 'pending' });
});

test('a daemon that stops under a wait refuses it rather than spinning', async () => {
  const { h, options } = setup();
  const waiting = prControl.wait(options, wait('merged'));
  await settle();
  h.poller.halt();
  await expect(waiting).rejects.toThrow('the daemon is stopping');
  await expect(prControl.wait(options, wait('merged'))).rejects.toThrow('the daemon is stopping');
});

test('a wait on a named commit stops when someone else pushes over it', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { head: 'aaaa1', checks: 'PENDING', running: ['test'] });
  const waiting = prControl.wait(options, wait('checks', { sha: 'bbbb2' }));
  await settle();
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'bbbb2', checks: 'PENDING', running: ['test'] });
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.set('o/r#7', { head: 'cccc3', checks: 'SUCCESS', passed: ['test'] });
  await h.poller.tick();
  // One read of a third head may be a push in between: it must hold for a second.
  expect(await pending(waiting)).toBe(true);
  // A poll that fails reads nothing new: the same read is not a second one.
  h.github.fail('boom');
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.fail(null);
  await h.poller.tick();
  expect(await waiting).toMatchObject({
    outcome: 'moved',
    sighting: { state: { headSha: 'cccc3' } },
  });
});

test('a wait that runs out on an old read says it is old, not that time ran out', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  clock.ms += 10 * 60_000;
  const waiting = prControl.wait(options, wait('checks', { timeoutMs: 60_000 }));
  await settle();
  h.github.fail('rate limit');
  clock.ms += 61_000;
  await h.poller.tick();
  expect(await waiting).toMatchObject({
    outcome: 'stale',
    sighting: { state: { checks: { state: 'SUCCESS' } } },
  });
});
