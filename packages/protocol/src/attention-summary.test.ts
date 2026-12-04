import { expect, test } from 'vitest';

import type { AttentionSummary } from './attention-summary.ts';
import { rpcResults } from './rpc-results.ts';

// The tree rows' data on `SessionSummary` (ADR 0042 § 17), as the device's guard takes it: each
// field optional, `attention` loose so an unknown chip still passes, a present one of its type.

const summary = {
  session: 's1',
  title: 'T',
  repo: '/r',
  branch: 'main',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: '2026-01-01T00:00:00Z',
};

const every: AttentionSummary = { attention: 'later_chip', lastStatus: 'green', unreadSeq: 12 };

test.each([
  [{}, true],
  [every, true],
  [{ attention: 1 }, false],
  [{ lastStatus: null }, false],
  [{ unreadSeq: 1.5 }, false],
  [{ unreadSeq: -1 }, false],
])('a summary with %j accepted=%s', (fields, expected) => {
  expect(rpcResults['sessions.list']([{ ...summary, ...fields }])).toBe(expected);
});
