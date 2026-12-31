import type { PullRequest } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pullRequests } from './pull-requests.ts';

const hour = 3_600_000;
const now = 100 * hour;
const awake = { now, isAwake: true, last: undefined, settled: undefined };
const made = (more: Partial<PullRequest> = {}): PullRequest => ({
  id: 'github.com/team/web#12',
  state: 'open',
  waits: true,
  title: 'Round once',
  checks: 'passed',
  review: null,
  ...more,
});
const shown = (more: Partial<PullRequest>, from = {}) =>
  pullRequests([made(more)], { ...awake, ...from }).at(0);
const age = (more: Partial<PullRequest>, from = {}) => shown(more, from)?.age;
const names = (of: readonly PullRequest[]) => pullRequests(of, awake).map(({ name }) => name);

test.each([
  ['github.com/team/web#12', 'https://github.com/team/web/pull/12'],
  ['example.com/team/web#12', undefined],
  ['github.com.example.com/team/web#12', undefined],
  ['github.com/../web#12', undefined],
  ['github.com/team/..#12', undefined],
  ['github.com/team/web/x#12', undefined],
  ['github.com/team/web?a=#12', undefined],
  ['github.com/team/web#0', undefined],
])('%s leads to %s', (id, href) => {
  expect(shown({ id })?.href).toBe(href);
});

test.each([
  [{}, 'Open. Checks passed.'],
  [{ checks: 'running', review: 'required' }, 'Open. Checks are running. Needs a review.'],
  [{ checks: 'failed', review: 'changes' }, 'Open. Checks failed. Changes were asked for.'],
  [{ checks: 'unknown', review: 'approved' }, 'Open. Its checks cannot be read. Approved.'],
  [{ checks: null }, 'Open. Nothing checks it.'],
  [{ title: undefined, checks: undefined }, 'Open.'],
  [
    { conflict: { commit: 'abc', told: true } },
    'Open. It has conflicts with its base branch. Checks passed.',
  ],
  [{ conflict: null }, 'Open. Checks passed.'],
  [{ state: 'merged', checks: 'failed' }, 'Merged.'],
  [{ state: 'closed' }, 'Closed without a merge.'],
] as const)('%j reads: %s', (more, about) => {
  expect(shown(more)?.about).toBe(about);
});

test.each([
  [{}, false],
  [{ checks: 'failed' }, true],
  [{ conflict: { commit: 'abc', told: false } }, true],
  [{ state: 'closed', conflict: { commit: 'abc', told: true } }, false],
] as const)('%j is bad: %s', (more, isBad) => {
  expect(shown(more)?.isBad).toBe(isBad);
});

test('how old it is is said when nobody looks any more, and of an open one only', () => {
  expect(age({})).toBeUndefined();
  const asleep = { isAwake: false, last: now - 3 * hour };
  expect(age({}, asleep)).toBe('As it was 3h ago. Its box is asleep.');
  expect(age({}, { isAwake: false })).toBe('This may be out of date: its box is asleep.');
  expect(age({ state: 'merged' }, asleep)).toBeUndefined();
  expect(age({}, { settled: now })).toBe('As it was a moment ago, when the session was settled.');
  const out = { trouble: 'signed_out', troubleSince: now - 5 * hour } as const;
  expect(age(out, asleep)).toBe('As it was 5h ago. Since then gh is not signed in on its box.');
  expect(age({ ...out, title: undefined, checks: undefined })).toBe(
    'Flux could not look at it yet: gh is not signed in on its box.',
  );
});

test('open ones come first and then the newest, with the repo if there are several', () => {
  const all = [
    made({ id: 'github.com/team/web#1' }),
    made({ id: 'github.com/team/web#2', state: 'merged' }),
    made({ id: 'github.com/team/web#3' }),
  ];
  expect(names(all)).toEqual(['#3', '#1', '#2']);
  expect(names([...all, made({ id: 'github.com/team/docs#4' })])).toEqual([
    'team/docs#4',
    'team/web#3',
    'team/web#1',
    'team/web#2',
  ]);
});
