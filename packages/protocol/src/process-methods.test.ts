import { expect, test } from 'vitest';

import type { ProcessMethods } from './process-methods.ts';
import { processMethods } from './process-methods.ts';
import { rpcMethods } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';

// The process registry's calls (ADR 0063 § 14): their params on the box and their results on the
// device, each merged into `rpcMethods` and `rpcResults` as is.

const params: [keyof ProcessMethods, unknown, boolean][] = [
  ['process.list', { session: 's' }, true],
  ['process.list', {}, false],
  ['process.list', { session: 1 }, false],
  ['process.stop', { session: 's', pid: 42 }, true],
  ['process.stop', { session: 's', pid: 0 }, false],
  ['process.stop', { session: 's', pid: -1 }, false],
  ['process.stop', { session: 's', pid: 4.2 }, false],
  ['process.stop', { session: 's', pid: '42' }, false],
  ['process.stop', { pid: 42 }, false],
];

test.each(params)('%s params %j accepted=%s', (method, value, expected) => {
  expect(processMethods.params[method](value)).toBe(expected);
  expect(rpcMethods[method]).toBe(processMethods.params[method]);
});

const row = { pid: 42, command: 'npm run dev', started: '2026-12-21T10:00:00.000Z' };

const results: [keyof ProcessMethods, unknown, boolean][] = [
  ['process.list', { processes: [] }, true],
  ['process.list', { processes: [row] }, true],
  ['process.list', { processes: [{ ...row, pid: 0 }] }, false],
  ['process.list', { processes: [{ ...row, command: 1 }] }, false],
  ['process.list', { processes: [{ pid: 42, command: 'x' }] }, false],
  ['process.list', {}, false],
  ['process.stop', {}, true],
  ['process.stop', { ok: true }, false],
];

test.each(results)('%s result %j accepted=%s', (method, value, expected) => {
  expect(processMethods.results[method](value)).toBe(expected);
  expect(rpcResults[method]).toBe(processMethods.results[method]);
});
