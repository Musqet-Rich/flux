import type { Ephemeral, RateWindow, SessionAccount, SessionSummary } from '@flux/protocol';

// The session summaries' Claude account and usage, kept current between lists. A live
// `rate_limit` event is folded in as the box files it (account/create-account-usage.ts): usage
// limits are the account's, so each window it names replaces that window's reading on every
// session on the logging session's account. A session without a named account (none known yet,
// or an API key) shares with nobody and takes it alone. Windows the event leaves out keep their
// last reading. Mutates the summaries in place, which are the store's reactive ones.

const sameAccount = (a: SessionAccount, b: SessionAccount | undefined): boolean =>
  b !== undefined && a.kind === b.kind && a.email === b.email && a.org === b.org;

const merged = (usage: RateWindow[] | undefined, windows: RateWindow[]): RateWindow[] => {
  const names = new Set(windows.map((w) => w.name));
  const kept = (usage ?? []).filter((w) => !names.has(w.name));
  return [...kept, ...windows].toSorted((a, b) => a.name.localeCompare(b.name));
};

const fold = (sessions: SessionSummary[], session: string, windows: RateWindow[]): void => {
  const source = sessions.find((s) => s.session === session);
  if (source === undefined || windows.length === 0) return;
  const account = source.account;
  const named = account?.email === undefined ? undefined : account;
  for (const s of sessions) {
    const shares = named === undefined ? s === source : sameAccount(named, s.account);
    if (shares) s.usage = merged(s.usage, windows);
  }
};

// A `session.account` frame restates the session's account and usage whole (the box saw it spawn,
// or a `/login` at a reading); an absent field is none, so it is deleted rather than left stale.
const frame = (
  sessions: SessionSummary[],
  data: Extract<Ephemeral, { type: 'session.account' }>,
): void => {
  const summary = sessions.find((s) => s.session === data.session);
  if (summary === undefined) return;
  if (data.account === undefined) Reflect.deleteProperty(summary, 'account');
  else summary.account = data.account;
  if (data.usage === undefined) Reflect.deleteProperty(summary, 'usage');
  else summary.usage = data.usage;
};

export const accountUsage: { fold: typeof fold; frame: typeof frame } = { fold, frame };
