import type { RateWindow, SessionAccount, TokenUsage } from '@flux/protocol';
import { eventPayloads } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { accountColumns } from '../account/account-columns.ts';
import { spendSql } from './spend-sql.ts';

// What `spend.read` reads from the one SQLite file (ADR 0063 § 11): each account's usage windows
// with the first reading since each window's reset (account/create-account-usage.ts writes them),
// the stop lines, and each session's `turn.ended` tokens. Only `spend.read` and
// `spend.setStopLine` call it, so no other code path ever sees a stop line.

export interface StoredWindow extends RateWindow {
  readAt?: string;
  firstUtilisation?: number;
  firstAt?: string;
}

// An `account_usage` key: a named account's stored JSON, or the id of a live session keeping its
// own readings (`session`). A session's own readings outlive it in the table, so an archived one's
// are not listed.
export interface StoredAccount {
  key: string;
  account?: SessionAccount;
  session?: string;
  windows: StoredWindow[];
  stopLine?: number;
}

export interface SessionTokens {
  today: TokenUsage;
  week: TokenUsage;
}

export interface SpendStore {
  accounts: () => StoredAccount[];
  // Every session with a `turn.ended` since `week`, its tokens since each bound.
  turns: (since: { today: string; week: string }) => Map<string, SessionTokens>;
  // Sets or (null) clears the key's stop line; false, writing nothing, for a key not listed.
  setStopLine: (key: string, stopLine: number | null) => boolean;
}

// CASE, not AND: SQLite may run `json_extract` on a key that is no JSON, and fail the query.
const named = `CASE WHEN json_valid(u.key) THEN json_extract(u.key, '$.email') IS NOT NULL
  ELSE 0 END`;

const statements = (db: DatabaseSync) => ({
  windows: db.prepare(
    `SELECT u.key, u.name, u.utilisation, u.resets_at, u.read_at, u.first_utilisation, u.first_at,
       ${named} AS named FROM account_usage u LEFT JOIN sessions s ON s.session = u.key
     WHERE ${named} OR s.archived = 0 ORDER BY u.key, u.name`,
  ),
  stopLines: db.prepare('SELECT key, stop_line FROM spend_stop_lines'),
  setStopLine: db.prepare(
    `INSERT INTO spend_stop_lines (key, stop_line) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET stop_line = excluded.stop_line`,
  ),
  clearStopLine: db.prepare('DELETE FROM spend_stop_lines WHERE key = ?'),
  turns: db.prepare(spendSql.turns),
});

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const real = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

const accountOf = (key: string): SessionAccount | undefined => {
  try {
    const value: unknown = JSON.parse(key);
    return accountColumns.isAccount(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

// A stored reading the wire would refuse (out of range, unparsed) is left out, as the session
// summary leaves it out (account/account-columns.ts), so one bad row never fails the page.
const isWindow = (v: unknown): v is RateWindow => eventPayloads.rate_limit({ windows: [v] });

const windowOf = (row: Record<string, unknown>): StoredWindow | undefined => {
  const window = { name: row['name'], utilisation: row['utilisation'], resetsAt: row['resets_at'] };
  if (!isWindow(window)) return undefined;
  const readAt = text(row['read_at']);
  const firstUtilisation = real(row['first_utilisation']);
  const firstAt = text(row['first_at']);
  return {
    ...window,
    ...(readAt === undefined ? {} : { readAt }),
    ...(firstUtilisation === undefined ? {} : { firstUtilisation }),
    ...(firstAt === undefined ? {} : { firstAt }),
  };
};

const zero = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

const tokensOf = (row: Record<string, unknown>): SessionTokens => {
  const tokens = { today: zero(), week: zero() };
  for (const key of spendSql.keys) {
    tokens.today[key] = Number(row[`today_${key}`] ?? 0);
    tokens.week[key] = Number(row[`week_${key}`] ?? 0);
  }
  return tokens;
};

export const createSpendStore = (db: DatabaseSync): SpendStore => {
  const st = statements(db);
  const accounts = (): StoredAccount[] => {
    const lines = new Map(st.stopLines.all().map((r) => [String(r['key']), r['stop_line']]));
    const byKey = new Map<string, StoredAccount>();
    for (const row of st.windows.all()) {
      const key = String(row['key']);
      let entry = byKey.get(key);
      if (entry === undefined) {
        const account = row['named'] === 1 ? accountOf(key) : undefined;
        // Out of range, as only a hand-edited row can be, it reads as unset, not a failed page.
        const line = real(lines.get(key));
        const stopLine = line !== undefined && line > 0 && line <= 1 ? line : undefined;
        entry = {
          key,
          ...(account === undefined ? { session: key } : { account }),
          windows: [],
          ...(stopLine === undefined ? {} : { stopLine }),
        };
        byKey.set(key, entry);
      }
      const window = windowOf(row);
      if (window !== undefined) entry.windows.push(window);
    }
    return [...byKey.values()];
  };
  return {
    accounts,
    turns: (since) =>
      new Map(st.turns.all(since).map((row) => [String(row['session']), tokensOf(row)])),
    setStopLine: (key, stopLine) => {
      if (!accounts().some((a) => a.key === key)) return false;
      if (stopLine === null) st.clearStopLine.run(key);
      else st.setStopLine.run(key, stopLine);
      return true;
    },
  };
};
