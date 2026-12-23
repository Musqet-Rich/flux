import type { Ephemeral, RateWindow, SessionAccount, SessionSummary } from '@flux/protocol';

// The session summaries' Claude account and usage, kept current between lists. A live
// `rate_limit` event is folded in as the box files it (account/create-account-usage.ts): usage
// limits are the account's, so the reading replaces the whole set of windows on every session
// on the logging session's account. A session without a named account (none known yet, or an API
// key) shares with nobody and takes it alone. An empty reading changes nothing. Mutates the
// summaries in place, which are the store's reactive ones.

const sameAccount = (a: SessionAccount, b: SessionAccount | undefined): boolean =>
  b !== undefined && a.kind === b.kind && a.email === b.email && a.org === b.org;

// The sessions that share the given one's limits: every one on its named account, or it alone.
const sharing = (sessions: SessionSummary[], source: SessionSummary): SessionSummary[] => {
  const { account } = source;
  if (account?.email === undefined) return [source];
  return sessions.filter((s) => sameAccount(account, s.account));
};

const fold = (sessions: SessionSummary[], session: string, windows: RateWindow[]): void => {
  const source = sessions.find((s) => s.session === session);
  if (source === undefined || windows.length === 0) return;
  const usage = windows.toSorted((a, b) => a.name.localeCompare(b.name));
  for (const s of sharing(sessions, source)) s.usage = usage;
};

// A `session.account` frame restates the session's account and usage whole (the box saw it spawn,
// or a `/login` at a reading, or filed a reading under no account); an absent field is none, so it
// is deleted rather than left stale. The usage is the account's, so it reaches every session on it:
// one frame undoes a fold of a reading that was another account's.
const frame = (
  sessions: SessionSummary[],
  data: Extract<Ephemeral, { type: 'session.account' }>,
): void => {
  const summary = sessions.find((s) => s.session === data.session);
  if (summary === undefined) return;
  if (data.account === undefined) Reflect.deleteProperty(summary, 'account');
  else summary.account = data.account;
  for (const s of sharing(sessions, summary)) {
    if (data.usage === undefined) Reflect.deleteProperty(s, 'usage');
    else s.usage = data.usage;
  }
};

export const accountUsage: { fold: typeof fold; frame: typeof frame } = { fold, frame };
