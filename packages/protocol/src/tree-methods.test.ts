import { expect, test } from 'vitest';

import { eventPayloads } from './event-payloads.ts';
import { rpcMethods } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';
import type { OpenPayload, TreeChange, TreeMethods } from './tree-methods.ts';

// The operator's tree calls (ADR 0042 § 1): their params on the box, and `TreeChange` on the
// device for both.

const s = { session: 's' };

const params: [keyof TreeMethods, unknown, boolean][] = [
  ['sessions.setChain', { ...s, chain: true }, true],
  ['sessions.setChain', { ...s, chain: 'yes' }, false],
  ['sessions.setChain', s, false],
  ['sessions.setParent', { ...s, parent: 'fm' }, true],
  ['sessions.setParent', { ...s, parent: null }, true],
  ['sessions.setParent', { ...s, parent: '' }, false],
  ['sessions.setParent', s, false],
  ['sessions.release', s, true],
  ['sessions.release', {}, true],
  ['sessions.release', { session: '' }, false],
  ['sessions.release', null, false],
];

test.each(params)('%s params %j accepted=%s', (method, value, expected) => {
  expect(rpcMethods[method](value)).toBe(expected);
});

const change: TreeChange = { adopted: ['a'], unassigned: ['b'] };

test.each([
  [change, true],
  [{ adopted: [] }, false],
  [{ adopted: [1], unassigned: [] }, false],
])('a TreeChange result %j accepted=%s', (value, expected) => {
  expect(rpcResults['sessions.setChain'](value)).toBe(expected);
  expect(rpcResults['sessions.setParent'](value)).toBe(expected);
});

// The `open` event (ADR 0063 § 1.4): the tier a loose string, `by` absent for the operator's open.
const opened: OpenPayload = {
  session: 'b1',
  title: 'Fix login',
  tier: 'builder',
  repo: '/r',
  branch: 'fix',
  harness: 'claude',
  by: 'l1',
};

test.each([
  [opened, true],
  [{ ...opened, by: undefined }, true],
  [{ ...opened, tier: 'later_tier' }, true],
  [{ ...opened, session: '' }, false],
  [{ ...opened, by: '' }, false],
  [{ ...opened, tier: 1 }, false],
  [{ ...opened, branch: undefined }, false],
])('an open payload %j accepted=%s', (value, expected) => {
  expect(eventPayloads.open(value)).toBe(expected);
});
