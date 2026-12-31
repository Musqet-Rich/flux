import { expect, test } from 'vitest';

import { lookWords } from './look-words.ts';
import {
  type GithubAnswer,
  pullRequestAnswer,
  type Seen,
  type SeenDetails,
} from './pull-request-answer.ts';

const one = 'github.com/team/web#1';
const two = 'github.com/team/web#2';
const plain = {
  title: 'Fix the clock',
  state: 'OPEN',
  headRefOid: 'abc',
  reviewDecision: null,
  reviews: { nodes: [] },
  statusCheckRollup: null,
};
// An answer to the question about these two. If it is none, everything about it is wrong.
const none: GithubAnswer = { seen: new Map(), details: new Map(), refused: new Set(['none']) };
const answer = (data: unknown, errors?: unknown): GithubAnswer =>
  pullRequestAnswer(JSON.stringify({ data, errors }), [one, two]) ?? none;
// What is seen of one with this.
const seen = (more: object): Seen | undefined =>
  answer({ p0: { pullRequest: { ...plain, ...more } } }).seen.get(one);
const checks = (state: unknown, conclusions: readonly unknown[] = ['SUCCESS'], oid = 'abc') => ({
  statusCheckRollup: {
    state,
    commit: { oid },
    contexts: { nodes: conclusions.map((conclusion) => ({ conclusion })) },
  },
});
const reviews = (...all: readonly (readonly [string, string])[]) => ({
  reviews: { nodes: all.map(([login, state]) => ({ state, author: { login } })) },
});

const budget = (rateLimit: object): GithubAnswer['left'] => answer({ rateLimit }).left;

test('each is found again by its place in the question', () => {
  const second = { ...plain, title: 'Another', state: 'MERGED', headRefOid: 'def' };
  const all = answer({ p1: { pullRequest: second }, p0: { pullRequest: plain } });
  const nothing = { checks: null, review: null };
  expect([...all.seen]).toEqual([
    [one, { ...nothing, state: 'open', head: 'abc', title: 'Fix the clock' }],
    [two, { ...nothing, state: 'merged', head: 'def', title: 'Another' }],
  ]);
  expect(all.refused.size).toBe(0);
  expect(all).not.toHaveProperty('left');
});

test.each([
  ['OPEN', 'open'],
  ['MERGED', 'merged'],
  ['CLOSED', 'closed'],
])('%s is told as %s', (state, told) => {
  expect(seen({ state })?.state).toBe(told);
});

test('one that is gone or not to be seen is refused, and the others are still answered', () => {
  const gone = { type: 'NOT_FOUND', path: ['p1'], message: 'secret words' };
  const deep = { type: 'FORBIDDEN', path: ['p1', 'pullRequest'] };
  for (const error of [gone, deep, { ...gone, type: 'INSUFFICIENT_SCOPES' }]) {
    const all = answer({ p0: { pullRequest: plain }, p1: null }, [error]);
    expect([...all.seen.keys()]).toEqual([one]);
    expect([...all.refused]).toEqual([two]);
  }
});

test('one that went wrong in another way got no answer this time', () => {
  const all = answer({ p0: { pullRequest: plain }, p1: null }, [{ type: 'ODD', path: ['p1'] }]);
  expect([...all.seen.keys()]).toEqual([one]);
  expect(all.refused.size).toBe(0);
});

test.each([
  ['nothing', ''],
  ['no JSON', '<html>'],
  ['nothing about them', '{"message":"Bad credentials"}'],
  ['only errors', '{"data":null,"errors":[{"type":"RATE_LIMITED"}]}'],
  ['a list', '[1]'],
])('%s is no answer', (_, text) => {
  expect(pullRequestAnswer(text, [one])).toBeUndefined();
});

test('its tests are those of its last commit', () => {
  expect(seen({})?.checks).toBeNull();
  expect(seen(checks('SUCCESS'))?.checks).toBe('passed');
  expect(seen(checks('PENDING'))?.checks).toBe('running');
  expect(seen(checks('EXPECTED'))?.checks).toBe('running');
  expect(seen(checks('FAILURE'))?.checks).toBe('failed');
  expect(seen(checks('ERROR'))?.checks).toBe('failed');
  expect(seen(checks('SUCCESS', ['SUCCESS'], 'before'))?.checks).toBe('running');
});

// What is told of the tests of one with this, if something went wrong as well.
const told = (more: object, error: object): Seen['checks'] =>
  answer({ p0: { pullRequest: { ...plain, ...more } } }, [error]).seen.get(one)?.checks;

test('tests that may not be read are not taken for none', () => {
  const hidden = { type: 'FORBIDDEN', path: ['p0', 'pullRequest', 'statusCheckRollup'] };
  const deep = { ...hidden, path: [...hidden.path, 'contexts'] };
  expect(told({}, hidden)).toBe('unknown');
  expect(told(checks('SUCCESS', []), deep)).toBe('unknown');
  expect(told(checks('FAILURE', []), deep)).toBe('failed');
  expect(told({}, { ...hidden, path: ['p0', 'pullRequest', 'reviews'] })).toBeNull();
  expect(told({}, { ...hidden, path: ['p1', 'pullRequest', 'statusCheckRollup'] })).toBeNull();
});

test('with all of its tests skipped nothing was tested', () => {
  expect(seen(checks('SUCCESS', ['SKIPPED', 'SKIPPED']))?.checks).toBeNull();
  expect(seen(checks('SUCCESS', ['SKIPPED', 'SUCCESS']))?.checks).toBe('passed');
  // Those that are no runs of GitHub's own have no such word.
  expect(seen(checks('SUCCESS', [undefined]))?.checks).toBe('passed');
});

test('the decision of the repo comes before what single reviewers say', () => {
  const approved = reviews(['a', 'APPROVED']);
  expect(seen({ ...approved, reviewDecision: 'REVIEW_REQUIRED' })?.review).toBe('required');
  expect(seen({ ...approved, reviewDecision: 'CHANGES_REQUESTED' })?.review).toBe('changes');
  expect(seen({ reviewDecision: 'APPROVED' })?.review).toBe('approved');
});

test('without a decision the last word of each reviewer counts', () => {
  const asks = ['a', 'CHANGES_REQUESTED'] as const;
  const agrees = ['a', 'APPROVED'] as const;
  expect(seen(reviews())?.review).toBeNull();
  expect(seen(reviews(['a', 'COMMENTED']))?.review).toBeNull();
  expect(seen(reviews(asks, agrees))?.review).toBe('approved');
  expect(seen(reviews(asks, ['b', 'APPROVED']))?.review).toBe('changes');
  expect(seen(reviews(agrees, ['a', 'COMMENTED']))?.review).toBe('approved');
  expect(seen(reviews(asks, ['a', 'DISMISSED']))?.review).toBeNull();
});

test('a long title is cut, and an odd or empty one is not told', () => {
  expect(seen({ title: 'x'.repeat(1000) })?.title?.length).toBeLessThanOrEqual(300);
  expect(seen({ title: '' })?.title).toBeNull();
  expect(seen({ title: 5, headRefOid: 5 })).toMatchObject({ title: null, head: null });
});

test('what is left of the budget is told if it is said in full', () => {
  const resetAt = '2030-01-01T00:00:00Z';
  expect(budget({ remaining: 5, resetAt })).toEqual({ questions: 5, until: Date.parse(resetAt) });
  expect(budget({ remaining: 5 })).toBeUndefined();
  expect(budget({ resetAt })).toBeUndefined();
});

// The rest of what is seen of one with this.
const detailsOf = (more: object): SeenDetails | undefined =>
  answer({ p0: { pullRequest: { ...plain, ...more } } }).details.get(one);
const contexts = (nodes: readonly unknown[], totalCount?: number, oid = 'abc') => ({
  statusCheckRollup: { state: 'PENDING', commit: { oid }, contexts: { nodes, totalCount } },
});

const run = (name: string, status: string, conclusion: string | null) => ({
  name,
  status,
  conclusion,
});
const reviewed = (state: string, submittedAt: unknown) => ({ state, submittedAt });

test('each of its tests is told by its name, whoever runs it', () => {
  const nodes = [
    run('build', 'COMPLETED', 'SUCCESS'),
    run('plain', 'COMPLETED', 'NEUTRAL'),
    run('lint', 'COMPLETED', 'FAILURE'),
    run('slow', 'COMPLETED', 'TIMED_OUT'),
    run('docs', 'COMPLETED', 'SKIPPED'),
    run('e2e', 'IN_PROGRESS', null),
    // One that is run again keeps what it came to before for a while.
    run('again', 'QUEUED', 'FAILURE'),
    { context: 'other/ci', state: 'SUCCESS' },
    { context: 'other/slow', state: 'PENDING' },
    { context: 'other/bad', state: 'ERROR' },
    { name: 'x'.repeat(1000), context: 5 },
    {},
  ];
  expect(
    detailsOf(contexts(nodes))?.tests.map(({ name, how }) => [name.slice(0, 20), how]),
  ).toEqual([
    ['build', 'passed'],
    ['plain', 'passed'],
    ['lint', 'failed'],
    ['slow', 'failed'],
    ['docs', 'skipped'],
    ['e2e', 'running'],
    ['again', 'running'],
    ['other/ci', 'passed'],
    ['other/slow', 'running'],
    ['other/bad', 'failed'],
    ['x'.repeat(20), 'running'],
    ['one without a name', 'running'],
  ]);
  expect(detailsOf(contexts(nodes))?.tests[10]?.name).toHaveLength(300);
});

test('it is told if there are more tests than were asked for', () => {
  expect(detailsOf(contexts([{}], 2))?.hasMore).toBe(true);
  expect(detailsOf(contexts([{}], 1))?.hasMore).toBe(false);
  expect(detailsOf({})).toEqual({ tests: [], hasMore: false, hasConflicts: false });
});

test('right after a push nothing is told of the tests of the commit before', () => {
  const before = contexts([run('build', 'COMPLETED', 'SUCCESS')], 2, 'before');
  expect(detailsOf(before)).toMatchObject({ tests: [], hasMore: false });
  expect(lookWords.stands({ head: 'abc', checks: 'running' }, detailsOf(before))).toBe(
    'Its last commit is abc. Checks are running.',
  );
});

test('conflicts are told once GitHub knows of them', () => {
  expect(detailsOf({ mergeable: 'CONFLICTING' })?.hasConflicts).toBe(true);
  expect(detailsOf({ mergeable: 'UNKNOWN' })?.hasConflicts).toBe(false);
  expect(detailsOf({ mergeable: 'UNKNOWN' })?.isMergeable).toBeUndefined();
  expect(detailsOf({ mergeable: 'MERGEABLE' })).toMatchObject({
    hasConflicts: false,
    isMergeable: true,
  });
});

test('of the reviews that ask for changes the last one is told', () => {
  const nodes = [
    reviewed('CHANGES_REQUESTED', '2030-01-01T00:00:00Z'),
    reviewed('CHANGES_REQUESTED', '2030-01-02T00:00:00Z'),
    reviewed('CHANGES_REQUESTED', null),
    reviewed('APPROVED', '2030-01-03T00:00:00Z'),
  ];
  expect(detailsOf({ reviews: { nodes } })?.changesAt).toBe(Date.parse('2030-01-02T00:00:00Z'));
  expect(
    detailsOf({ reviews: { nodes: [reviewed('APPROVED', '2030-01-03T00:00:00Z')] } }),
  ).not.toHaveProperty('changesAt');
});
