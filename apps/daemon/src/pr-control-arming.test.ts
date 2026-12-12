import { expect, test } from 'vitest';

import type { FakePr } from '../test/fake-github.ts';
import { prControlRig } from '../test/pr-control-rig.ts';
import { prArming } from './pr-arming.ts';
import { prControl } from './pr-control.ts';

// CI armed by removing and re-adding a label (`ci-checks`) between two polls leaves the label set
// as it was, so no read shows a relabelling (pr-known.ts); until the run the label starts shows
// its checks, the head's checks are the finished ones from before. A `checks` or `clean` wait
// holds its verdict until that run completes, or the grace runs out with no run (pr-arming.ts).

const { setup, wait, pending } = prControlRig;

const at = (iso: string): string => new Date(Date.parse(iso)).toISOString();

// The tools' clock starts at 20:00:00; a step is one poll.
const minute = 60_000;

const rig = () => {
  const { h, options, clock } = setup();
  const later = (ms: number): void => {
    clock.ms += ms;
    h.clock.ms += ms;
  };
  // CI ran on this head before: armed at 19:40, its run made a suite at once and passed.
  const before = {
    checks: 'SUCCESS',
    passed: ['lint', 'test'],
    labels: ['ci-checks'],
    labellings: [at('2026-12-04T19:40:00Z')],
    suites: [{ at: at('2026-12-04T19:40:02Z'), done: true }],
  };
  h.github.set('o/r#7', before);
  h.publish('s1', 'o/r', 7);
  const poll = async (pr: FakePr): Promise<void> => {
    h.github.set('o/r#7', pr);
    later(minute);
    await h.poller.tick();
  };
  return { h, options, later, before, poll };
};

test.each(['checks', 'clean'] as const)(
  'a %s wait after CI is re-armed with the same label takes no verdict from the run before',
  async (until) => {
    const { h, options, later, before, poll } = rig();
    await h.poller.tick();
    later(5000);
    // The agent removes and re-adds `ci-checks`: the same labels, a new labelling, no run yet.
    const labellings = [...before.labellings, at('2026-12-04T20:00:04Z')];
    const rearmed = { ...before, labellings };
    h.github.set('o/r#7', rearmed);
    const waiting = prControl.wait(options, wait(until));
    await poll(rearmed);
    expect(await pending(waiting)).toBe(true);
    // GitHub queues the run: its suite shows before any of its jobs do.
    const queued = { at: at('2026-12-04T20:00:07Z') };
    await poll({ ...rearmed, suites: [...before.suites, queued] });
    expect(await pending(waiting)).toBe(true);
    const running = { checks: 'PENDING', passed: [], running: ['lint', 'test'] };
    await poll({
      ...rearmed,
      ...running,
      suites: [...before.suites, queued],
      mergeState: 'BLOCKED',
    });
    expect(await pending(waiting)).toBe(true);
    await poll({ ...rearmed, suites: [...before.suites, { ...queued, done: true }] });
    expect(await waiting).toMatchObject({ outcome: 'met' });
  },
);

test('a review label added just before the arming one does not answer it', async () => {
  const { h, options, later, before, poll } = rig();
  await h.poller.tick();
  later(5000);
  // `review-me` at 20:00:02 and `ci-checks` at 20:00:04: the review run is made, skips, and ends
  // before GitHub queues the CI run.
  const labellings = [...before.labellings, at('2026-12-04T20:00:02Z'), at('2026-12-04T20:00:04Z')];
  const review = { at: at('2026-12-04T20:00:05Z'), done: true };
  const rearmed = { ...before, labellings, labels: ['ci-checks', 'review-me'] };
  h.github.set('o/r#7', rearmed);
  const waiting = prControl.wait(options, wait('checks'));
  await poll({ ...rearmed, suites: [...before.suites, review], skipped: ['review'] });
  await poll({ ...rearmed, suites: [...before.suites, review], skipped: ['review'] });
  expect(await pending(waiting)).toBe(true);
  const ci = { at: at('2026-12-04T20:00:07Z'), done: true };
  await poll({ ...rearmed, suites: [...before.suites, review, ci], skipped: ['review'] });
  expect(await waiting).toMatchObject({ outcome: 'met' });
});

test('a clean wait on a branch behind its base is stuck while the CI it armed still runs', async () => {
  const { h, options, later, before, poll } = rig();
  await h.poller.tick();
  later(5000);
  const labellings = [...before.labellings, at('2026-12-04T20:00:04Z')];
  const running = { at: at('2026-12-04T20:00:07Z') };
  const behind = {
    ...before,
    labellings,
    suites: [...before.suites, running],
    checks: 'PENDING',
    passed: [],
    running: ['lint', 'test'],
    mergeState: 'BEHIND',
  };
  h.github.set('o/r#7', behind);
  const waiting = prControl.wait(options, wait('clean'));
  await poll(behind);
  expect(await waiting).toMatchObject({ outcome: 'stuck' });
});

test('a labelling no workflow run follows holds a checks wait for the grace only', async () => {
  const { h, options, later, before, poll } = rig();
  await h.poller.tick();
  later(5000);
  const labelled = {
    ...before,
    labels: ['ci-checks', 'docs'],
    labellings: [...before.labellings, at('2026-12-04T20:00:04Z')],
    // Another app's suite, made after the labelling, stays queued for good and answers nothing.
    suites: [...before.suites, { at: at('2026-12-04T20:00:10Z'), app: true }],
  };
  h.github.set('o/r#7', labelled);
  const waiting = prControl.wait(options, wait('checks'));
  // Two reads: the first shows a new label set, and is not firm on that account alone.
  await poll(labelled);
  await poll(labelled);
  expect(await pending(waiting)).toBe(true);
  await poll(labelled);
  expect(await waiting).toMatchObject({ outcome: 'met' });
});

const state = (pr: { labellings?: string[]; runs?: { at: string; done: boolean }[] }) => ({
  ...pr,
  repo: 'o/r',
  number: 7,
  url: '',
  state: 'OPEN',
  author: 'agent',
  headRef: 'feature',
  headSha: 'sha1',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: null,
  labels: [],
  reviews: [],
  checks: { state: 'SUCCESS', runs: [] },
});

const labelled = Date.parse('2026-12-04T20:00:04Z');

test('a run GitHub dates to the labelling’s second answers it', () => {
  const runs = [{ at: '2026-12-04T20:00:04Z', done: true }];
  expect(prArming.unanswered(state({ labellings: ['2026-12-04T20:00:04Z'], runs }), labelled)).toBe(
    false,
  );
});

test('an unfinished run holds only when a labelling came before it', () => {
  const runs = [{ at: '2026-12-04T20:00:04Z', done: false }];
  expect(prArming.unanswered(state({ runs }), labelled)).toBe(false);
  const late = labelled + 60 * minute;
  expect(prArming.unanswered(state({ labellings: ['2026-12-04T20:00:04Z'], runs }), late)).toBe(
    true,
  );
});

test('each recent labelling wants a run of its own, counted from the earliest', () => {
  const labellings = ['2026-12-04T20:00:02Z', '2026-12-04T20:00:04Z'];
  const runs = [
    { at: '2026-12-04T20:00:03Z', done: true },
    { at: '2026-12-04T20:00:05Z', done: true },
  ];
  expect(prArming.unanswered(state({ labellings, runs }), labelled)).toBe(false);
  expect(prArming.unanswered(state({ labellings, runs: runs.slice(0, 1) }), labelled)).toBe(true);
});

test('a box clock behind GitHub’s holds an unanswered labelling, not ahead of it', () => {
  const pr = state({ labellings: ['2026-12-04T20:00:04Z'] });
  expect(prArming.unanswered(pr, labelled - 10 * minute)).toBe(true);
  expect(prArming.unanswered(pr, labelled + prArming.graceMs)).toBe(false);
});
