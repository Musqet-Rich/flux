import { expect, test } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prControl } from './pr-control.ts';

// flux_pr_status's daemon side and the guard (ADR 0045); waits are in pr-control-wait.test.ts.

const { setup, status, wait, settle, pending } = prControlRig;

test('the guard takes both verbs in their shapes and nothing else', () => {
  expect(prControl.is(status)).toBe(true);
  expect(prControl.is(wait('checks', { sha: 'ABC1234', timeoutMs: 5 }))).toBe(true);
  expect(prControl.is({ ...status, number: 0 })).toBe(false);
  expect(prControl.is({ ...status, repo: '' })).toBe(false);
  expect(prControl.is({ ...status, session: '' })).toBe(false);
  expect(prControl.is(wait('checks', { sha: 'not-a-sha' }))).toBe(false);
  // ADR 0058's background wait, flagged only as true.
  expect(prControl.is(wait('merged', { background: true, timeoutMs: 86_400_000 }))).toBe(true);
  expect(prControl.is(wait('merged', { background: false }))).toBe(false);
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

test('a status given a shorter timeout answers pending once it runs out', async () => {
  const { h, options, clock } = setup();
  h.github.fail('boom');
  const asked = prControl.status(options, { ...status, timeoutMs: 30_000 });
  await settle();
  await h.poller.tick();
  expect(await pending(asked)).toBe(true);
  clock.ms += 31_000;
  await h.poller.tick();
  expect(await asked).toEqual({ repo: 'o/r', number: 7, outcome: 'pending', sighting: null });
});
