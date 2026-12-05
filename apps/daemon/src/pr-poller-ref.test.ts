import { expect, test } from 'vitest';

import { prPollerRef } from './pr-poller-ref.ts';

// Which PR the poller watches (ADR 0045): `owner/name` or a github.com URL, held to the
// characters GitHub allows so the query can inline them.

test.each([
  ['o/r', 7, { owner: 'o', name: 'r', number: 7 }],
  [' Acme/flux.js ', 3, { owner: 'Acme', name: 'flux.js', number: 3 }],
  ['https://github.com/o/r', 7, { owner: 'o', name: 'r', number: 7 }],
  ['https://github.com/o/r.git', 7, { owner: 'o', name: 'r', number: 7 }],
  ['https://github.com/o/r/pull/12', 7, { owner: 'o', name: 'r', number: 12 }],
  ['https://github.com/o/r/pull/12/', 0, { owner: 'o', name: 'r', number: 12 }],
])('%s with %i reads as %j', (repo, number, expected) => {
  expect(prPollerRef.parse(repo, number)).toEqual(expected);
});

test.each([
  ['o', 7],
  ['o/r/x', 7],
  ['o/r', 0],
  ['o/r', 1.5],
  ['o/r', -2],
  // Past GraphQL's 32-bit Int.
  ['o/r', 2 ** 31],
  ['-o/r', 7],
  ['o/..', 7],
  ['o/r"){x}', 7],
  ['https://gitlab.com/o/r', 7],
  ['https://github.com/o"/r', 7],
])('%s with %i is refused', (repo, number) => {
  expect(prPollerRef.parse(repo, number)).toBeNull();
});

test('a pr.published names its PR only when it is a GitHub one', () => {
  expect(prPollerRef.fromPublished({ repo: 'o/r', identifier: '19' })).toEqual({
    owner: 'o',
    name: 'r',
    number: 19,
  });
  expect(prPollerRef.fromPublished({ repo: '', identifier: '' })).toBeNull();
  expect(prPollerRef.fromPublished({ repo: 'o/r', identifier: 'abc' })).toBeNull();
});

test('the key ignores case, as GitHub does, and the repo keeps it', () => {
  const ref = { owner: 'Acme', name: 'Flux', number: 4 };
  expect(prPollerRef.key(ref)).toBe('acme/flux#4');
  expect(prPollerRef.repoOf(ref)).toBe('Acme/Flux');
});
