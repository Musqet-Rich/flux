import { expect, test } from 'vitest';

import type { PrAnswer } from './pr-control.ts';
import type { PrState } from './pr-poller-parse.ts';
import { prToolsText } from './pr-tools-text.ts';

// What an agent reads back from flux_pr.

const at = '2026-12-05T10:00:00.000Z';

const state = (over: Partial<PrState> = {}): PrState => ({
  repo: 'o/r',
  number: 7,
  url: 'https://github.com/o/r/pull/7',
  state: 'OPEN',
  author: 'agent',
  headRef: 'feature',
  headSha: '0123456789abcdef',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  reviewDecision: null,
  labels: [],
  reviews: [],
  checks: { state: null, runs: [] },
  ...over,
});

const answer = (outcome: PrAnswer['outcome'], s: PrState | null = state()): PrAnswer => ({
  repo: 'o/r',
  number: 7,
  outcome,
  sighting: { state: s, at },
});

test('a status is the state alone, every part on its line', () => {
  expect(prToolsText(answer('known')).split('\n')).toEqual([
    'o/r#7 is OPEN: https://github.com/o/r/pull/7',
    'author agent, branch feature at 0123456789ab',
    'checks: none reported yet',
    'review decision: none',
    'merge state: BLOCKED (mergeable: MERGEABLE)',
    `Read from GitHub at ${at} by the daemon's poller, which asks about every watched PR about once a minute; asking again sooner returns the same answer.`,
  ]);
});

test('checks name what failed and what still runs; reviews the last three; labels when any', () => {
  const runs = [
    { name: 'lint', conclusion: 'FAILURE' },
    { name: 'skip', conclusion: 'SKIPPED' },
    ...Array.from({ length: 10 }, (_, i) => ({ name: `t${String(i)}`, conclusion: null })),
  ];
  const reviews = ['a', 'b', 'c', ''].map((author) => ({
    state: 'COMMENTED',
    author,
    submittedAt: at,
  }));
  const text = prToolsText(
    answer(
      'known',
      state({
        author: '',
        checks: { state: 'FAILURE', runs },
        reviews,
        reviewDecision: 'REVIEW_REQUIRED',
        labels: ['review-me'],
      }),
    ),
  );
  expect(text).toContain('author unknown,');
  expect(text).toContain(
    'checks: FAILURE: failed: lint (failure); still running: t0, t1, t2, t3, t4, t5, t6, t7 and 2 more (of 12, 1 skipped)',
  );
  expect(text).toContain(
    `review decision: REVIEW_REQUIRED; latest: b COMMENTED at ${at}, c COMMENTED at ${at}, unknown COMMENTED at ${at}`,
  );
  expect(text).toContain('labels: review-me');
  const passed = { state: 'SUCCESS', runs: [{ name: 'test', conclusion: 'SUCCESS' }] };
  expect(prToolsText(answer('known', state({ checks: passed })))).toContain(
    'checks: SUCCESS: none failed or running of 1',
  );
  // Past the first 50 the rollup still names the verdict the list cannot show.
  const many = Array.from({ length: 50 }, (_, i) => ({
    name: `c${String(i)}`,
    conclusion: 'SUCCESS',
  }));
  expect(
    prToolsText(answer('known', state({ checks: { state: 'FAILURE', runs: many } }))),
  ).toContain('checks: FAILURE: none failed or running of the first 50 listed');
  expect(prToolsText(answer('known', state({ checks: { state: 'PENDING', runs: [] } })))).toContain(
    'checks: PENDING: none listed for this head yet',
  );
});

test('with no state, the line alone', () => {
  expect(prToolsText({ ...answer('pending'), sighting: null })).toMatch(
    /^The daemon's poller has not read o\/r#7 from GitHub yet .* You are subscribed to it all the same/u,
  );
  expect(prToolsText(answer('gone', null))).toBe(
    'GitHub says o/r#7 does not exist, or this login cannot see it. It is not watched.',
  );
  const refused = {
    ...answer('refused', null),
    sighting: { state: null, at, refused: 'FORBIDDEN' },
  };
  expect(prToolsText(refused)).toMatch(
    /^GitHub will not tell this login about o\/r#7 \(FORBIDDEN\)/u,
  );
  expect(prToolsText({ ...answer('refused'), sighting: null })).toContain('(refused)');
  expect(prToolsText({ ...answer('told'), sighting: null })).toBe(
    'This session was already told o/r#7 merged; a merged PR is not polled again.',
  );
});

test('a stale status says when it was read, before the state', () => {
  const lines = prToolsText(answer('stale')).split('\n');
  expect(lines[0]).toBe(
    `The daemon has not read o/r#7 from GitHub lately (GitHub has been failing or rate-limiting, and its poller backs off), so this is the state it read at ${at}.`,
  );
  expect(lines[1]).toBe('o/r#7 is OPEN: https://github.com/o/r/pull/7');
  expect(prToolsText({ ...answer('stale'), sighting: null })).toContain('an unknown time');
});

test('a rollup with no state reads as none', () => {
  const odd = { state: '', runs: [{ name: 'test', conclusion: null }] };
  expect(prToolsText(answer('known', state({ checks: odd })))).toContain(
    'checks: none: still running: test (of 1)',
  );
});

test('every check skipped reads as none ran', () => {
  const runs = [
    { name: 'lint', conclusion: 'SKIPPED' },
    { name: 'test', conclusion: 'SKIPPED' },
  ];
  const skipped = state({ checks: { state: 'SUCCESS', runs } });
  expect(prToolsText(answer('known', skipped))).toContain(
    'checks: SUCCESS, but every check was skipped (of 2): none ran',
  );
  const ran = state({
    checks: { state: 'SUCCESS', runs: [...runs, { name: 'notes', conclusion: 'SUCCESS' }] },
  });
  expect(prToolsText(answer('known', ran))).toContain(
    'checks: SUCCESS: none failed or running of 3, 2 skipped',
  );
});
