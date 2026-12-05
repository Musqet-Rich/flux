import { expect, test } from 'vitest';

import { eventPayloads } from './event-payloads.ts';
import type { RoutingPayloads } from './routing-payloads.ts';

// [type, value, accepted], read through eventPayloads so the spread is covered too. Kinds and
// reasons are loose strings: a value this build has never heard of still passes.
const cases: [keyof RoutingPayloads, unknown, boolean][] = [
  ['routed', { target: 'm1', entryId: 'e1', kind: 'done', waking: true }, true],
  ['routed', { target: 'm1', entryId: 'e1', kind: 'contract', waking: false }, true],
  ['routed', { target: 'm1', entryId: 'e1', kind: 'done' }, false],
  ['routed', { target: 'm1', entryId: 1, kind: 'done', waking: true }, false],
  ['routed', { entryId: 'e1', kind: 'done', waking: true }, false],
  ['wake', { entries: ['e1', 'e2'], superseded: [] }, true],
  ['wake', { entries: ['e1'], superseded: [], operator: true }, true],
  ['wake', { entries: ['e1'], superseded: [], operator: 'yes' }, false],
  ['wake', { entries: ['e1'] }, false],
  ['wake', { entries: [1], superseded: [] }, false],
  ['escalated', { reason: 'stuck', entryId: 'e1', target: 'm1' }, true],
  ['escalated', { reason: 'storm' }, true],
  ['escalated', { reason: 'stuck', entryId: 2 }, false],
  ['escalated', { entryId: 'e1' }, false],
];

test.each(cases)('%s payload %j accepted=%s', (type, value, expected) => {
  expect(eventPayloads[type](value)).toBe(expected);
});
