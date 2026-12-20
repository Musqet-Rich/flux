import { expect, test } from 'vitest';

import type { SessionSummary } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';

// The session's account and usage, its manager flag, "was under" hint and background PR wait, on
// `SessionSummary`, as the device's guard takes them: all optional, `kind` loose so a later kind
// still passes, the windows checked as `rate_limit`'s are.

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

const window = { name: 'five_hour', utilisation: 0.42, resetsAt: '2026-01-01T05:00:00.000Z' };

type Every = 'account' | 'usage' | 'manager' | 'tier' | 'wasUnder' | 'prWait';
const every: Pick<SessionSummary, Every> = {
  account: { kind: 'oauth', email: 'someone@example.com', org: 'Example Org' },
  usage: [window, { ...window, name: 'seven_day', utilisation: 0.12 }],
  manager: true,
  tier: 'lead',
  wasUnder: 'g1',
  prWait: 268,
};

test.each([
  [{}, true],
  [every, true],
  [{ account: { kind: 'api_key' } }, true],
  [{ account: { kind: 'later_kind', email: 'a@b.c' } }, true],
  [{ usage: [] }, true],
  [{ account: null }, false],
  [{ account: { email: 'a@b.c' } }, false],
  [{ account: { kind: 'oauth', email: 1 } }, false],
  [{ account: { kind: 'oauth', org: false } }, false],
  [{ usage: {} }, false],
  [{ usage: [{ ...window, utilisation: 1.5 }] }, false],
  [{ usage: [{ ...window, resetsAt: 0 }] }, false],
  [{ manager: 'yes' }, false],
  [{ wasUnder: 1 }, false],
  [{ tier: 'later_tier' }, true],
  [{ tier: 1 }, false],
  [{ prWait: 0 }, false],
  [{ prWait: '268' }, false],
])('a summary with %j accepted=%s', (fields, expected) => {
  expect(rpcResults['sessions.list']([{ ...summary, ...fields }])).toBe(expected);
});
