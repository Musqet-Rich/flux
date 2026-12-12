import { getEventListeners } from 'node:events';
import { expect, test } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prControl } from './pr-control.ts';

// flux_pr_wait's daemon side (ADR 0045), over the real poller as in pr-control.test.ts.

const { setup, status, wait, settle, pending } = prControlRig;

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

test('a checks wait on a head with no check at all ends after the grace, not the timeout', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  const waiting = prControl.wait(options, wait('checks'));
  await settle();
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  // The poller read the head at the start; three minutes on, still nothing.
  clock.ms += 3 * 60_000;
  await h.poller.tick();
  expect(await waiting).toMatchObject({
    outcome: 'no_checks',
    sighting: { state: { checks: { state: null, runs: [] } } },
  });
});

test('the no-CI grace counts from the wait, not only from a head read long before', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  // An hour on, the same head (CI may start without a push: a draft marked ready).
  clock.ms += 60 * 60_000;
  h.clock.ms += 60 * 60_000;
  await h.poller.tick();
  const waiting = prControl.wait(options, wait('checks'));
  expect(await pending(waiting)).toBe(true);
  clock.ms += 3 * 60_000;
  h.clock.ms += 3 * 60_000;
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'no_checks' });
});

test('a checks wait already answered when it is made still waits for a read asked for after it', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  // A moment on, the agent waits: the read before may predate what it just did.
  clock.ms += 5000;
  h.clock.ms += 5000;
  const waiting = prControl.wait(options, wait('checks'));
  expect(await pending(waiting)).toBe(true);
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met' });
});

test('a read whose poll began before the wait, though it landed after, is not its verdict', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  // The poll asks GitHub, the agent waits a moment later, then the answer lands.
  const polling = h.poller.tick();
  clock.ms += 5000;
  h.clock.ms += 5000;
  const waiting = prControl.wait(options, wait('checks'));
  await polling;
  expect(await pending(waiting)).toBe(true);
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met' });
});

test('a clean wait on a PR already clean also waits for a read asked for after it', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  clock.ms += 5000;
  h.clock.ms += 5000;
  const waiting = prControl.wait(options, wait('clean'));
  expect(await pending(waiting)).toBe(true);
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met' });
});

test('a checks wait after arming CI with a label takes neither the read before nor the first with the label', async () => {
  const { h, options, clock } = setup();
  const later = (ms: number): void => {
    clock.ms += ms;
    h.clock.ms += ms;
  };
  // Before the arming label, one check runs and the rest are skipped: GitHub calls it SUCCESS.
  const before = { checks: 'SUCCESS', passed: ['notes'], skipped: ['lint', 'test'] };
  h.github.set('o/r#7', before);
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  later(5000);
  // The label is on, but GitHub has not listed the runs it starts yet.
  h.github.set('o/r#7', { ...before, labels: ['ci-checks'] });
  const waiting = prControl.wait(options, wait('checks'));
  expect(await pending(waiting)).toBe(true);
  later(60_000);
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.set('o/r#7', {
    checks: 'PENDING',
    passed: ['notes'],
    running: ['lint', 'test'],
    labels: ['ci-checks'],
  });
  later(60_000);
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  h.github.set('o/r#7', {
    checks: 'SUCCESS',
    passed: ['notes', 'lint', 'test'],
    labels: ['ci-checks'],
  });
  later(60_000);
  await h.poller.tick();
  expect(await waiting).toMatchObject({
    outcome: 'met',
    sighting: { state: { checks: { state: 'SUCCESS' }, labels: ['ci-checks'] } },
  });
});

test('a checks wait on a head whose every check was skipped ends after the grace, saying so', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', skipped: ['lint', 'test'] });
  const waiting = prControl.wait(options, wait('checks'));
  await settle();
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  clock.ms += 3 * 60_000;
  h.clock.ms += 3 * 60_000;
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'no_checks' });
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

// A long wait sees many polls on one connection's signal: each poll's listeners go when it ends,
// so they never pile up (Node warns past 10), and the caller going away leaves none behind, its
// place in the poller's list of waiters included.
test("a long wait holds no more than one poll's listeners on its caller's signal", async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  const gone = new AbortController();
  const waiting = prControl.wait(options, wait('merged'), gone.signal);
  // Twelve polls, one after another, each read by the wait.
  await Array.from({ length: 12 }).reduce<Promise<void>>(async (before) => {
    await before;
    await settle();
    await h.poller.tick();
  }, Promise.resolve());
  await settle();
  // The wait's own timer-or-abort listener and its place in the poller's list.
  expect(getEventListeners(gone.signal, 'abort')).toHaveLength(2);
  gone.abort();
  expect(await waiting).toMatchObject({ outcome: 'timeout' });
  expect(getEventListeners(gone.signal, 'abort')).toHaveLength(0);
});

test('a daemon that stops under a wait refuses it rather than spinning', async () => {
  const { h, options } = setup();
  const waiting = prControl.wait(options, wait('merged'));
  await settle();
  h.poller.halt();
  await expect(waiting).rejects.toThrow('the daemon is stopping');
  await expect(prControl.wait(options, wait('merged'))).rejects.toThrow('the daemon is stopping');
});

test('a wait the daemon halts under looks once more at what the last poll read', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  // The poll reads (and logs) a push, then the daemon halts before the wait hears of it, as when it
  // halts part way through a poll split across queries: the next daemon starts from the moved
  // baseline and would not count the push.
  const halting = {
    ...options,
    prPoller: {
      watch: h.poller.watch,
      known: h.poller.known,
      cache: h.poller.cache,
      polled: async (): Promise<boolean> => {
        h.github.set('o/r#7', { head: 'sha2' });
        await h.poller.tick();
        return false;
      },
    },
  };
  expect(await prControl.wait(halting, wait('change'))).toMatchObject({
    outcome: 'met',
    sighting: { state: { headSha: 'sha2' } },
  });
});

// A poller whose polls each run, in turn, one of `polls`: what happens during it, then true for a
// poll done or false for one the daemon halted part way through. Past the list, a poll halts.
type Poll = [during: () => Promise<void>, done: boolean];

const pollsThen = (
  h: ReturnType<typeof setup>['h'],
  options: ReturnType<typeof setup>['options'],
  polls: Poll[],
) => ({
  ...options,
  prPoller: {
    watch: h.poller.watch,
    known: h.poller.known,
    cache: h.poller.cache,
    polled: async (): Promise<boolean> => {
      const [during, done] = polls.shift() ?? [() => Promise.resolve(), false];
      await during();
      return done;
    },
  },
});

// Friction 13: the halted look carries the read before it as `prior`, so a third head read twice,
// the second time by the halted poll, is `moved` there as on the normal path.
test('a halted look counts the read before it: a head moved past the named commit', async () => {
  const { h, options } = setup();
  h.github.set('o/r#7', { head: 'aaaa1', checks: 'PENDING', running: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  h.github.set('o/r#7', { head: 'cccc3', checks: 'PENDING', running: ['test'] });
  const tick = (): Promise<void> => h.poller.tick();
  const halting = pollsThen(h, options, [
    [tick, true],
    [tick, false],
  ]);
  expect(await prControl.wait(halting, wait('checks', { sha: 'bbbb2' }))).toMatchObject({
    outcome: 'moved',
    sighting: { state: { headSha: 'cccc3' } },
  });
});

// Friction 14: a halted poll that read nothing new judges nothing, as the normal path never judges
// a read it has already looked at, so time alone answers nothing: here a head with no check since
// the wait began, read again two minutes in and still fresh at the halt, a minute and a half on,
// when the head is past the grace.
test('a halted poll that read nothing new answers nothing, past the no-checks grace', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', {});
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  const read = async (): Promise<void> => {
    clock.ms += 2 * 60_000;
    h.clock.ms = clock.ms;
    await h.poller.tick();
  };
  const later = (): Promise<void> => {
    clock.ms += 90_000;
    return Promise.resolve();
  };
  const halting = pollsThen(h, options, [
    [read, true],
    [later, false],
  ]);
  await expect(prControl.wait(halting, wait('checks'))).rejects.toThrow('the daemon is stopping');
});

test('a daemon that halts does not answer a wait from an old read', async () => {
  const { h, options, clock } = setup();
  h.github.set('o/r#7', { checks: 'SUCCESS', passed: ['test'] });
  h.publish('s1', 'o/r', 7);
  await h.poller.tick();
  // GitHub has failed for ten minutes: the verdict read then may be on a head since pushed over.
  clock.ms += 10 * 60_000;
  h.poller.halt();
  await expect(prControl.wait(options, wait('checks'))).rejects.toThrow('the daemon is stopping');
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
