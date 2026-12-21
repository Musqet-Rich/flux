import { expect, test } from 'vitest';

import { rpcMethods } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';
import { spendMethods } from './spend-methods.ts';

const tokens = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
const row = { session: 's', title: 'T', today: tokens, week: tokens };
const spend = {
  accounts: [
    {
      key: '{"kind":"oauth","email":"a@example.com"}',
      account: { kind: 'oauth', email: 'a@example.com' },
      windows: [
        { name: 'seven_day', utilisation: 0.4, resetsAt: 'r', readAt: 'a', projected: 1.2 },
      ],
      stopLine: 0.8,
    },
    { key: 'k1', session: 'k1', windows: [] },
  ],
  director: { head: { ...row, tier: 'director' }, sessions: [] },
  leads: [{ head: { ...row, tier: 'lead' }, sessions: [{ ...row, archived: true }] }],
  unmanaged: [row],
  since: { today: 't', week: 'w' },
};

test.each([
  [{ key: 'k', stopLine: 0.5 }, true],
  [{ key: 'k', stopLine: 1 }, true],
  [{ key: 'k', stopLine: null }, true],
  [{ key: 'k', stopLine: 0 }, false],
  [{ key: 'k', stopLine: 1.5 }, false],
  [{ key: 'k' }, false],
  [{ key: '', stopLine: 0.5 }, false],
])('spend.setStopLine params %o are %s', (params, ok) => {
  expect(rpcMethods['spend.setStopLine'](params)).toBe(ok);
});

test('spend.read takes no params', () => {
  expect(rpcMethods['spend.read']({})).toBe(true);
  expect(rpcMethods['spend.read']({ all: true })).toBe(false);
});

test('a spend.read result is checked down to each row', () => {
  const guard = rpcResults['spend.read'];
  expect(guard(spend)).toBe(true);
  const window = spend.accounts[0]?.windows[0];
  const bad = [
    { ...spend, accounts: [{ ...spend.accounts[0], stopLine: 2 }] },
    { ...spend, accounts: [{ key: 'k', windows: [{ ...window, utilisation: 2 }] }] },
    { ...spend, accounts: [{ key: 'k', windows: [{ ...window, projected: -1 }] }] },
    { ...spend, unmanaged: [{ ...row, week: { ...tokens, input: 1.5 } }] },
    { ...spend, leads: [{ head: row }] },
    { ...spend, director: row },
    { ...spend, since: { today: 't' } },
  ];
  for (const value of bad) expect(guard(value)).toBe(false);
});

test('a usage totals its four counts', () => {
  expect(spendMethods.total(tokens)).toBe(10);
});
