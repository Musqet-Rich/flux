import { expect, test } from 'vitest';

import { renderAccountUsage } from './render-account-usage.ts';

const now = Date.parse('2026-12-04T20:00:00.000Z');

const fiveHour = { name: 'five_hour', utilisation: 0.42, resetsAt: '2026-12-04T22:10:00.000Z' };
const weekly = { name: 'seven_day', utilisation: 0.123, resetsAt: '2026-12-08T00:00:00.000Z' };
const opus = { name: 'seven_day_opus', utilisation: 0.9, resetsAt: '2026-12-08T00:00:00.000Z' };
const alice = { kind: 'oauth', email: 'alice@example.com', org: 'Example Org' };

test.each([
  [
    'account, org and both windows',
    { account: alice, usage: [weekly, opus, fiveHour] },
    '  acct alice@example.com (Example Org) 5h 42% (resets 2h10m) weekly 12% (resets 3d)',
  ],
  [
    'an account with no org and no readings yet',
    { account: { kind: 'oauth', email: 'bob@example.com' } },
    '  acct bob@example.com',
  ],
  ['an API key', { account: { kind: 'api_key' } }, '  acct API key'],
  ['readings without an account', { usage: [fiveHour] }, '  usage 5h 42% (resets 2h10m)'],
  [
    'a window past its reset is left out',
    { account: alice, usage: [{ ...fiveHour, resetsAt: '2026-12-04T19:00:00.000Z' }, weekly] },
    '  acct alice@example.com (Example Org) weekly 12% (resets 3d)',
  ],
  ['neither (pi, opencode)', {}, ''],
  ['an unknown kind without an email', { account: { kind: 'later' } }, ''],
  ['malformed fields', { account: 'x', usage: [{ name: 'five_hour' }] }, ''],
])('%s', (_name, session, expected) => {
  expect(renderAccountUsage(session, now)).toBe(expected);
});
