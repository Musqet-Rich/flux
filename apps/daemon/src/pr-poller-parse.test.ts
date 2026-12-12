import { expect, test } from 'vitest';

import { githubFixture } from '../test/github-fixture.ts';
import { prPollerParse } from './pr-poller-parse.ts';
import { prPollerQuery } from './pr-poller-query.ts';

// The poller's parser against GitHub's own answers to the poller's own query (ADR 0045), captured
// by fixtures/github/capture.ts: five PRs of one repository (a labelled dependabot PR with a failed
// check, and merged ones), and a batch with a PR that does not exist.

test('the captured query is the one the builder makes today', () => {
  for (const name of ['pr-batch', 'pr-missing', 'pr-reviews']) {
    const { capturedQuery, queries } = githubFixture(name);
    expect(queries).toEqual([capturedQuery]);
  }
});

test('reads state, author, head, mergeability, reviews and the check rollup of each PR', () => {
  const { body, slots } = githubFixture('pr-batch');
  const { prs, rateLimit } = prPollerParse(body, slots);
  expect(prs.get('acme-acme/flux#104')).toMatchObject({
    repo: 'Acme-Acme/flux',
    number: 104,
    url: 'https://github.com/Acme-Acme/flux/pull/104',
    state: 'CLOSED',
    author: 'dependabot',
    headRef: 'dependabot/github_actions/actions/upload-artifact-7.0.2',
    headSha: expect.stringMatching(/^504d36c62259/u),
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: null,
    labels: ['dependencies', 'github_actions'],
    reviews: [],
    checks: {
      state: 'FAILURE',
      runs: expect.arrayContaining([
        { name: 'audit (prod deps, fail on high or critical)', conclusion: 'FAILURE' },
        { name: 'check (node 26)', conclusion: 'SUCCESS' },
      ]),
    },
  });
  expect(prs.get('acme-acme/flux#147')).toMatchObject({
    state: 'MERGED',
    checks: { state: 'SUCCESS' },
  });
  expect(prs.get('acme-acme/flux#148')).toMatchObject({ state: 'MERGED', mergeable: 'UNKNOWN' });
  expect(prs.size).toBe(6);
  expect(rateLimit).toEqual({ remaining: 4122, resetAt: '2026-12-12T10:07:56Z' });
});

test('a PR GitHub cannot find is null and the rest of the batch still reads', () => {
  const { body, slots } = githubFixture('pr-missing');
  const { prs } = prPollerParse(body, slots);
  expect(prs.get('acme-acme/flux#99999')).toBeNull();
  expect(prs.get('acme-acme/flux#104')).toMatchObject({
    state: 'CLOSED',
    checks: { state: 'FAILURE' },
  });
});

test('an answer without data fails with GitHub messages, or says it had none', () => {
  const limited = '{"errors":[{"type":"RATE_LIMITED","message":"API rate limit exceeded"}]}';
  expect(() => prPollerParse(limited, [])).toThrow('API rate limit exceeded');
  expect(() => prPollerParse('{}', [])).toThrow('GitHub answered without data');
  const secondary = '{"message":"You have exceeded a secondary rate limit","status":"403"}';
  expect(() => prPollerParse(secondary, [])).toThrow('secondary rate limit');
  expect(() => prPollerParse('not json', [])).toThrow(SyntaxError);
});

test('a commit status reads as a check, pending until it settles; odd shapes read as empty', () => {
  const slots = prPollerQuery([{ owner: 'o', name: 'r', number: 1 }]).flatMap((q) => q.slots);
  const statuses = [
    { __typename: 'StatusContext', context: 'ci/legacy', state: 'PENDING' },
    { __typename: 'StatusContext', context: 'ci/other', state: 'FAILURE' },
    'junk',
  ];
  const pr = {
    state: 'OPEN',
    reviews: { nodes: [{ state: 'COMMENTED', submittedAt: 'x', author: null }, 3] },
    labels: { nodes: [{ name: 'bug' }, null] },
    headRefOid: 'abc',
    statusCheckRollup: { state: 'FAILURE', commit: { oid: 'abc' }, contexts: { nodes: statuses } },
  };
  const { prs, rateLimit } = prPollerParse(JSON.stringify({ data: { r0: { p0: pr } } }), slots);
  expect(prs.get('o/r#1')).toMatchObject({
    url: '',
    labels: ['bug'],
    reviews: [{ state: 'COMMENTED', author: '', submittedAt: 'x' }],
    checks: {
      state: 'FAILURE',
      runs: [
        { name: 'ci/legacy', conclusion: null },
        { name: 'ci/other', conclusion: 'FAILURE' },
      ],
    },
  });
  expect(rateLimit).toBeNull();
});

test('a head with no rollup has no checks', () => {
  const { body, slots } = githubFixture('pr-reviews');
  const pr = prPollerParse(body, slots).prs.get('cli/cli#15237');
  expect(pr).toMatchObject({ state: 'CLOSED', checks: { state: null, runs: [] } });
  // Labelled once, but with no rollup no check suite is read.
  expect(pr).toMatchObject({ labellings: ['2026-12-04T16:17:09Z'] });
  expect(pr?.runs).toBeUndefined();
});

test('reads when labels were added and the workflow runs on the head, not other apps’ suites', () => {
  const { body, slots } = githubFixture('pr-batch');
  // Dependabot labelled it twice; the second labelling queued a run two seconds later. A third
  // suite at push time, another app's, is still queued and has no workflow run.
  expect(prPollerParse(body, slots).prs.get('acme-acme/flux#104')).toMatchObject({
    labellings: ['2026-10-10T20:08:38Z', '2026-10-10T20:08:39Z'],
    runs: [
      { at: '2026-10-10T20:08:37Z', done: true },
      { at: '2026-10-10T20:08:41Z', done: true },
    ],
  });
});

test('a labelling or a suite with no readable time is left out', () => {
  const slots = prPollerQuery([{ owner: 'o', name: 'r', number: 1 }]).flatMap((q) => q.slots);
  const suites = [
    { createdAt: 'soon', status: 'IN_PROGRESS', workflowRun: {} },
    { createdAt: '2026-12-04T20:00:07Z', status: 'COMPLETED', workflowRun: {} },
  ];
  const p0 = {
    headRefOid: 'h',
    timelineItems: { nodes: [{ createdAt: '2026-12-04T20:00:04Z' }, { createdAt: null }] },
    statusCheckRollup: { state: 'SUCCESS', commit: { oid: 'h', checkSuites: { nodes: suites } } },
  };
  const { prs } = prPollerParse(JSON.stringify({ data: { r0: { p0 } } }), slots);
  expect(prs.get('o/r#1')).toMatchObject({
    labellings: ['2026-12-04T20:00:04Z'],
    runs: [{ at: '2026-12-04T20:00:07Z', done: true }],
  });
});

// A passing rollup that says it is for `commit`.
const rollup = (commit: unknown) => ({
  state: 'SUCCESS',
  commit,
  contexts: { nodes: [{ __typename: 'CheckRun', name: 'ci', conclusion: 'SUCCESS' }] },
});

test('a rollup for another commit than the head, or naming none, reads as pending, with no runs', () => {
  const slots = prPollerQuery([
    { owner: 'o', name: 'r', number: 1 },
    { owner: 'o', name: 'r', number: 2 },
  ]).flatMap((q) => q.slots);
  const data = {
    r0: {
      // The old commit's finished run is not the head's.
      p0: {
        headRefOid: 'new',
        statusCheckRollup: rollup({
          oid: 'old',
          checkSuites: { nodes: [{ createdAt: '2026-12-04T20:00:00Z', workflowRun: {} }] },
        }),
      },
      p1: { headRefOid: 'new', statusCheckRollup: rollup(null) },
    },
  };
  const { prs } = prPollerParse(JSON.stringify({ data }), slots);
  expect([...prs.values()].map((pr) => pr?.checks)).toEqual([
    { state: 'PENDING', runs: [] },
    { state: 'PENDING', runs: [] },
  ]);
  expect([...prs.values()].map((pr) => pr?.runs)).toEqual([undefined, undefined]);
});

test('a null GitHub says nothing of is left out; an unreadable reset time is no rate limit', () => {
  const slots = prPollerQuery([{ owner: 'o', name: 'r', number: 1 }]).flatMap((q) => q.slots);
  const body = {
    data: { rateLimit: { remaining: 1, resetAt: 'soon' }, r0: { p0: null } },
    errors: [{ type: 'FORBIDDEN', path: ['r0', 'p0'], message: 'SSO' }],
  };
  const { prs, refused, rateLimit } = prPollerParse(JSON.stringify(body), slots);
  expect(prs.size).toBe(0);
  // Kept aside, with GitHub's error type, for the PR tools to say why.
  expect([...refused]).toEqual([['o/r#1', 'FORBIDDEN']]);
  expect(rateLimit).toBeNull();
});

test('only an access refusal is kept as refused; another error at a PR is just unread', () => {
  const slots = prPollerQuery([
    { owner: 'o', name: 'r', number: 1 },
    { owner: 'o', name: 'r', number: 2 },
    { owner: 'o', name: 'r', number: 3 },
  ]).flatMap((q) => q.slots);
  const body = {
    data: { r0: { p0: null, p1: null, p2: null } },
    errors: [
      { path: ['r0', 'p0'] },
      { type: 'SERVICE_UNAVAILABLE', path: ['r0', 'p1'] },
      { type: 'INSUFFICIENT_SCOPES', path: ['r0', 'p2'] },
    ],
  };
  const { prs, refused } = prPollerParse(JSON.stringify(body), slots);
  expect(prs.size).toBe(0);
  expect([...refused]).toEqual([['o/r#3', 'INSUFFICIENT_SCOPES']]);
});

test('a repository GitHub cannot find takes every PR asked of it', () => {
  const slots = prPollerQuery([
    { owner: 'o', name: 'gone', number: 1 },
    { owner: 'o', name: 'gone', number: 2 },
  ]).flatMap((q) => q.slots);
  const body = { data: { r0: null }, errors: [{ type: 'NOT_FOUND', path: ['r0'], message: 'x' }] };
  const { prs } = prPollerParse(JSON.stringify(body), slots);
  expect([...prs]).toEqual([
    ['o/gone#1', null],
    ['o/gone#2', null],
  ]);
});
