import { expect, test } from 'vitest';

import { rpcMethods } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';
import type { SharedMethods } from './shared-methods.ts';
import { sharedMethods } from './shared-methods.ts';

// The shared-folder calls (ADR 0063 § 9): their params on the box and their results on the
// device, each merged into `rpcMethods` and `rpcResults` as is.

const params: [keyof SharedMethods, unknown, boolean][] = [
  ['shared.list', { path: '' }, true],
  ['shared.list', { path: 'notes' }, true],
  ['shared.list', {}, false],
  ['shared.list', { path: 1 }, false],
  ['shared.recent', {}, true],
  ['shared.recent', { limit: 10 }, true],
  ['shared.recent', { limit: 0 }, false],
  ['shared.recent', { limit: 1.5 }, false],
  ['shared.recent', 'x', false],
  ['shared.read', { path: 'a.md' }, true],
  ['shared.read', { path: 'a.bin', offset: 0 }, true],
  ['shared.read', { path: 'a.bin', offset: -1 }, false],
  ['shared.read', { offset: 0 }, false],
];

test.each(params)('%s params %j accepted=%s', (method, value, expected) => {
  expect(sharedMethods.params[method](value)).toBe(expected);
  expect(rpcMethods[method]).toBe(sharedMethods.params[method]);
});

const entry = { name: 'a.md', kind: 'file', size: 3, modifiedAt: '2026-12-20T10:00:00.000Z' };
const file = { path: 'a.md', size: 3, modifiedAt: '2026-12-20T10:00:00.000Z' };
const content = { content: 'hi', binary: false, hash: 'h', size: 2, mime: 'text/markdown' };

const results: [keyof SharedMethods, unknown, boolean][] = [
  ['shared.list', { root: '/r', entries: [entry] }, true],
  ['shared.list', { root: '/r', entries: [{ ...entry, kind: 'link' }] }, false],
  ['shared.list', { root: '/r', entries: [{ ...entry, size: -1 }] }, false],
  ['shared.list', { entries: [] }, false],
  ['shared.recent', { root: '/r', files: [file] }, true],
  ['shared.recent', { root: '/r', files: [{ ...file, writer: { session: 's1' } }] }, true],
  [
    'shared.recent',
    { root: '/r', files: [{ ...file, writer: { session: 's1', title: 'Build' } }] },
    true,
  ],
  ['shared.recent', { root: '/r', files: [{ ...file, writer: { title: 'Build' } }] }, false],
  ['shared.recent', { root: '/r', files: [{ ...file, modifiedAt: 1 }] }, false],
  ['shared.read', content, true],
  ['shared.read', { content: 'aGk=', binary: true, truncated: true, size: 9, mime: 'x/y' }, true],
  ['shared.read', { ...content, mime: undefined }, false],
  ['shared.read', { ...content, size: 'big' }, false],
  ['shared.read', { ...content, binary: 'no' }, false],
];

test.each(results)('%s result %j accepted=%s', (method, value, expected) => {
  expect(sharedMethods.results[method](value)).toBe(expected);
  expect(rpcResults[method]).toBe(sharedMethods.results[method]);
});
