import { expect, test } from 'vitest';

import { accountKey, sessionSpend, spendAccount, spendFixture } from '../../test/spend-fixture.ts';
import { spendRows } from './spend-rows.ts';

const now = Date.parse('2026-12-21T12:00:00Z');
const titleOf = (session: string): string => `Session ${session}`;

test('an account shows its weekly and 5-hour use, reset, projection and stop line', () => {
  const view = spendRows.spendView(spendFixture(), titleOf, now);
  const [account] = view.accounts;
  expect(account).toMatchObject({
    key: accountKey('ops'),
    label: 'ops@example.com',
    own: false,
    stopLine: 80,
    pastStop: false,
  });
  expect(account?.week).toMatchObject({
    percent: '42%',
    fill: 42,
    stale: false,
    projected: '130%',
    over: true,
  });
  expect(account?.week?.renew).not.toBe('');
  expect(account?.fiveHour).toMatchObject({ percent: '10%', projected: null, over: false });
});

test('a passed reset reads stale, with no projection and no renewal', () => {
  const past = spendAccount('old', {
    windows: [
      { name: 'seven_day', utilisation: 0.9, resetsAt: '2026-12-20T00:00:00Z', projected: 2 },
    ],
    stopLine: 0.5,
  });
  const [account] = spendRows.spendView(spendFixture({ accounts: [past] }), titleOf, now).accounts;
  expect(account?.week).toMatchObject({ stale: true, projected: null, over: false, renew: '' });
  expect(account?.fiveHour).toBeNull();
  // A reading from before the reset says nothing about this window's stop line.
  expect(account?.pastStop).toBe(false);
});

test('use at or past the stop line is flagged; no stop line draws none', () => {
  const at = spendAccount('at', { stopLine: 0.42 });
  const none = spendAccount('none');
  const [a, b] = spendRows.spendView(spendFixture({ accounts: [at, none] }), titleOf, now).accounts;
  expect(a?.pastStop).toBe(true);
  expect(b).toMatchObject({ stopLine: null, pastStop: false });
});

test('labels: an org beside the email, an API key, a session keeping its own readings', () => {
  const org = spendAccount('o', { account: { kind: 'oauth', email: 'o@example.com', org: 'Org' } });
  const key = spendAccount('k', { account: { kind: 'api_key' } });
  const bare = spendAccount('b', { account: { kind: 'oauth' } });
  const own: ReturnType<typeof spendAccount> = { ...spendAccount('s'), session: 's9' };
  delete own.account;
  const accounts = spendRows.spendView(
    spendFixture({ accounts: [org, key, bare, own] }),
    titleOf,
    now,
  ).accounts;
  expect(accounts.map((a) => [a.label, a.own])).toEqual([
    ['o@example.com (Org)', false],
    ['API key', false],
    ['Claude account', false],
    ['Session s9', true],
  ]);
});

test('sessions run biggest first by the week, within and across groups', () => {
  // Out of order on purpose: the page sorts again rather than trust the wire.
  const view = spendRows.spendView(spendFixture(), titleOf, now);
  expect(view.groups.map((g) => [g.role, g.id, g.week])).toEqual([
    ['director', 'dir', '70'],
    ['lead', 'lead-b', '5.0k'],
    ['lead', 'lead-a', '1.2k'],
  ]);
  // A head's own row sorts in among its sessions.
  expect(view.groups[2]?.rows.map((s) => [s.session, s.own])).toEqual([
    ['a2', false],
    ['a1', false],
    ['lead-a', true],
  ]);
  expect(view.groups[0]?.rows.map((s) => s.title)).toEqual(['Title dir (own)', 'Title dir-b']);
  expect(view.unmanaged.map((s) => [s.session, s.archived, s.deleted])).toEqual([
    ['u2', false, true],
    ['u1', true, false],
  ]);
});

test('no Director leaves only the Leads', () => {
  const spend = spendFixture();
  delete spend.director;
  expect(spendRows.spendView(spend, titleOf, now).groups.map((g) => g.id)).toEqual([
    'lead-b',
    'lead-a',
  ]);
});

test('a row carries today, the week and the week split by kind', () => {
  const row = sessionSpend('x', 0, {
    today: { input: 1200, output: 0, cacheRead: 0, cacheWrite: 0 },
    week: { input: 12_000, output: 3_400_000, cacheRead: 45_000_000, cacheWrite: 999 },
  });
  const view = spendRows.spendView(spendFixture({ unmanaged: [row] }), titleOf, now);
  expect(view.unmanaged[0]).toMatchObject({
    today: '1.2k',
    week: '48M',
    breakdown: 'in 12k · out 3.4M · cache read 45M · write 999',
  });
});

test('the stop-line field: blank clears, 0 < % <= 100 sets, the rest is refused', () => {
  expect(spendRows.parseStopLine('  ')).toBeNull();
  expect(spendRows.parseStopLine('80')).toBe(0.8);
  expect(spendRows.parseStopLine('12.5 %')).toBe(0.125);
  expect(spendRows.parseStopLine('100')).toBe(1);
  expect(spendRows.parseStopLine('.5')).toBe(0.005);
  for (const bad of ['0', '-5', '101', 'abc', 'NaN', 'Infinity', '0x10', '1e1', '5E1', '+5']) {
    expect(spendRows.parseStopLine(bad)).toBeUndefined();
  }
  expect(spendRows.stopLineText(null)).toBe('');
  expect(spendRows.stopLineText(spendRows.stopLinePercent(0.29))).toBe('29');
  expect(spendRows.stopLinePercent(0.0704)).toBe(7);
  expect(spendRows.stopLineText(12.5)).toBe('12.5');
});
