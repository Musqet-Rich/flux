import { expect, test } from 'vitest';

import type { HelloFlags } from './hello-flags.ts';
import { rpcResults } from './rpc-results.ts';

// The `hello` result's optional flags, as the device's guard takes them: each may be absent (a
// daemon before it shipped), and a present one must have its type.

const base = { protocol: 2, daemon: 'd', sessions: [] };

const every: HelloFlags = {
  vapidPublicKey: 'key',
  agents: ['claude', 'pi'],
  version: '1.0.0',
  home: '/home/user',
  context: true,
  alerts: true,
  attention: true,
  hierarchy: true,
  preview: true,
};

test.each([
  [{}, true],
  [every, true],
  [{ alerts: false }, true],
  [{ alerts: 'yes' }, false],
  [{ alerts: 1 }, false],
  [{ attention: false }, true],
  [{ attention: 'yes' }, false],
  [{ hierarchy: false }, true],
  [{ hierarchy: 1 }, false],
  [{ preview: false }, true],
  [{ preview: 'yes' }, false],
])('hello with flags %j accepted=%s', (flags, expected) => {
  expect(rpcResults.hello({ ...base, ...flags })).toBe(expected);
});
