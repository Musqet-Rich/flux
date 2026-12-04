import type { RateWindow, SessionAccount, SessionSummary } from '@flux/protocol';

// A live `rate_limit` event folded into the session summaries, as the box files it
// (account/create-account-usage.ts): usage limits are the account's, so each window it names
// replaces that window's reading on every session on the logging session's account. A session
// without a named account (none known yet, or an API key) shares with nobody and takes it alone.
// Windows the event leaves out keep their last reading. Mutates the summaries in place, which
// are the store's reactive ones.

const sameAccount = (a: SessionAccount, b: SessionAccount | undefined): boolean =>
  b !== undefined && a.kind === b.kind && a.email === b.email && a.org === b.org;

const merged = (usage: RateWindow[] | undefined, windows: RateWindow[]): RateWindow[] => {
  const names = new Set(windows.map((w) => w.name));
  const kept = (usage ?? []).filter((w) => !names.has(w.name));
  return [...kept, ...windows].toSorted((a, b) => a.name.localeCompare(b.name));
};

export const accountUsage = (
  sessions: SessionSummary[],
  session: string,
  windows: RateWindow[],
): void => {
  const source = sessions.find((s) => s.session === session);
  if (source === undefined || windows.length === 0) return;
  const account = source.account;
  const named = account?.email === undefined ? undefined : account;
  for (const s of sessions) {
    const shares = named === undefined ? s === source : sameAccount(named, s.account);
    if (shares) s.usage = merged(s.usage, windows);
  }
};
