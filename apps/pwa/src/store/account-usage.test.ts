import type { RateWindow, SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { accountUsage } from './account-usage.ts';

const row = (session: string, fields: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: session,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: '2026-12-04T20:00:00.000Z',
  ...fields,
});

const alice = { kind: 'oauth', email: 'alice@example.com', org: 'Example Org' };
const bob = { kind: 'oauth', email: 'bob@example.com' };
const fiveHour = (utilisation: number): RateWindow => ({
  name: 'five_hour',
  utilisation,
  resetsAt: '2026-12-05T01:00:00.000Z',
});
const weekly = (utilisation: number): RateWindow => ({
  name: 'seven_day',
  utilisation,
  resetsAt: '2026-12-09T00:00:00.000Z',
});

test('a reading reaches every session on the account, replacing its whole set', () => {
  const sessions = [
    row('a1', { account: alice, usage: [fiveHour(0.1), weekly(0.2)] }),
    row('a2', { account: { ...alice } }),
    row('b1', { account: bob, usage: [fiveHour(0.9)] }),
    row('p1', { harness: 'pi' }),
  ];
  accountUsage.fold(sessions, 'a2', [fiveHour(0.4)]);
  expect(sessions.map((s) => s.usage)).toEqual([
    [fiveHour(0.4)],
    [fiveHour(0.4)],
    [fiveHour(0.9)],
    undefined,
  ]);
});

test('a frame after a fold of another account’s reading undoes it on every session', () => {
  const usage = [fiveHour(0.1)];
  const sessions = [
    row('b1', { account: bob, usage }),
    row('b2', { account: bob, usage }),
    row('a1', { account: alice, usage: [weekly(0.8)] }),
  ];
  accountUsage.fold(sessions, 'b1', [fiveHour(0.9), weekly(0.8)]);
  accountUsage.frame(sessions, { type: 'session.account', session: 'b1', account: bob, usage });
  expect(sessions.map((s) => s.usage)).toEqual([usage, usage, [weekly(0.8)]]);
  accountUsage.frame(sessions, { type: 'session.account', session: 'b1', account: bob });
  expect(sessions.map((s) => s.usage)).toEqual([undefined, undefined, [weekly(0.8)]]);
});

test('the same email under another organisation is another account', () => {
  const sessions = [row('a1', { account: alice }), row('a2', { account: { ...alice, org: 'X' } })];
  accountUsage.fold(sessions, 'a1', [weekly(0.3)]);
  expect(sessions.map((s) => s.usage)).toEqual([[weekly(0.3)], undefined]);
});

test('a session with no named account, or an API key, takes the reading alone', () => {
  const sessions = [
    row('n1'),
    row('n2'),
    row('k1', { account: { kind: 'api_key' } }),
    row('k2', { account: { kind: 'api_key' } }),
  ];
  accountUsage.fold(sessions, 'n1', [fiveHour(0.5)]);
  accountUsage.fold(sessions, 'k1', [weekly(0.6)]);
  expect(sessions.map((s) => s.usage)).toEqual([
    [fiveHour(0.5)],
    undefined,
    [weekly(0.6)],
    undefined,
  ]);
});

test('an unknown session or an empty reading changes nothing', () => {
  const sessions = [row('a1', { account: alice })];
  accountUsage.fold(sessions, 'gone', [fiveHour(0.5)]);
  accountUsage.fold(sessions, 'a1', []);
  expect(sessions[0]?.usage).toBeUndefined();
});

test('a session.account frame restates the account and usage whole', () => {
  const sessions = [row('a1', { account: alice, usage: [weekly(0.2)] }), row('n1')];
  accountUsage.frame(sessions, {
    type: 'session.account',
    session: 'n1',
    account: bob,
    usage: [fiveHour(0.3)],
  });
  accountUsage.frame(sessions, { type: 'session.account', session: 'a1' });
  accountUsage.frame(sessions, { type: 'session.account', session: 'gone', account: bob });
  expect(sessions.map((s) => [s.account, s.usage])).toEqual([
    [undefined, undefined],
    [bob, [fiveHour(0.3)]],
  ]);
  expect(sessions[0]).not.toHaveProperty('account');
});
