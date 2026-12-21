import type { SessionSpend, Spend, SpendAccount, TokenUsage } from '@flux/protocol';

// A `spend.read` answer for the Spend page's tests. An account's `key` is built from its parts so
// no test line reads as a key literal.

export const usage = (input: number, cacheRead = 0, output = 0, cacheWrite = 0): TokenUsage => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});

export const sessionSpend = (
  session: string,
  week: number,
  extra: Partial<SessionSpend> = {},
): SessionSpend => ({
  session,
  title: `Title ${session}`,
  today: usage(Math.floor(week / 2)),
  week: usage(week),
  ...extra,
});

export const accountKey = (name: string): string => ['account', name].join(':');

export const spendAccount = (name: string, extra: Partial<SpendAccount> = {}): SpendAccount => ({
  key: accountKey(name),
  account: { kind: 'oauth', email: `${name}@example.com` },
  windows: [
    { name: 'seven_day', utilisation: 0.42, resetsAt: '2099-01-01T00:00:00Z', projected: 1.3 },
    { name: 'five_hour', utilisation: 0.1, resetsAt: '2099-01-01T00:00:00Z' },
  ],
  ...extra,
});

export const spendFixture = (extra: Partial<Spend> = {}): Spend => ({
  accounts: [spendAccount('ops', { stopLine: 0.8 })],
  director: { head: sessionSpend('dir', 50), sessions: [sessionSpend('dir-b', 20)] },
  leads: [
    {
      head: sessionSpend('lead-a', 10),
      sessions: [sessionSpend('a1', 300), sessionSpend('a2', 900)],
    },
    { head: sessionSpend('lead-b', 5000), sessions: [] },
  ],
  unmanaged: [sessionSpend('u1', 1, { archived: true }), sessionSpend('u2', 40, { deleted: true })],
  since: { today: '2026-12-21T00:00:00Z', week: '2026-12-15T00:00:00Z' },
  ...extra,
});
