import type { RateWindow, SessionAccount, SessionSummary } from '@flux/protocol';
import { eventPayloads, guards } from '@flux/protocol';

// The session row's account and its usage as the summary sends them, read by the session store.
// `account` is the JSON a spawn or a reading recorded (create-account-usage.ts), NULL for a session
// with neither since this shipped. Usage limits are the account's, so the windows are read in the
// same query from `account_usage` under the account's key, which every session on the account
// writes; a session without a named account keys its readings by its own id.

const { isRecord, isString, isOptional } = guards;

type AccountFields = Pick<SessionSummary, 'account' | 'usage'>;

// The `account_usage.key` of a `sessions` row. An `api_key` account names nobody, so two sessions
// on it are not known to share limits: each keeps its own. `json_valid` goes first because a
// malformed value would make `json_extract` fail the whole list; CASE stops at the first match.
const usageKey = `CASE WHEN NOT json_valid(sessions.account) THEN sessions.session
  WHEN json_extract(sessions.account, '$.email') IS NOT NULL THEN sessions.account
  ELSE sessions.session END`;

// Whether a key of `account_usage u` names an account, rather than being a session's own id. CASE,
// not AND: SQLite may run `json_extract` on a key that is no JSON, and fail the query.
const namedKey = `CASE WHEN json_valid(u.key) THEN json_extract(u.key, '$.email') IS NOT NULL
  ELSE 0 END`;

const read = `account, (SELECT json_group_array(json_object('name', u.name,
  'utilisation', u.utilisation, 'resetsAt', u.resets_at)) FROM account_usage u
  WHERE u.key = ${usageKey}) AS account_usage`;

const isAccount = (v: unknown): v is SessionAccount =>
  isRecord(v) &&
  isString(v['kind']) &&
  isOptional(v['email'], isString) &&
  isOptional(v['org'], isString);

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

// Checked as a `rate_limit` event's windows are, so a stored reading is never looser than the wire.
const isWindows = (v: unknown): v is RateWindow[] => eventPayloads.rate_limit({ windows: v });

const windowsOf = (value: unknown): RateWindow[] => {
  const windows = parsed(value);
  if (!isWindows(windows)) return [];
  return windows.toSorted((a, b) => a.name.localeCompare(b.name));
};

const fields = (row: Record<string, unknown>): AccountFields => {
  const account = parsed(row['account']);
  const usage = windowsOf(row['account_usage']);
  return {
    ...(isAccount(account) ? { account } : {}),
    ...(usage.length === 0 ? {} : { usage }),
  };
};

// The two fields copied from a record onto its summary, each only when present.
const copy = (r: AccountFields): AccountFields => ({
  ...(r.account === undefined ? {} : { account: r.account }),
  ...(r.usage === undefined ? {} : { usage: r.usage }),
});

// The stored form of an account, its fields in one order, so equal accounts key equal usage.
const serialise = (a: SessionAccount): string =>
  JSON.stringify({
    kind: a.kind,
    ...(a.email === undefined ? {} : { email: a.email }),
    ...(a.org === undefined ? {} : { org: a.org }),
  });

export const accountColumns: {
  read: string;
  usageKey: string;
  namedKey: string;
  fields: typeof fields;
  copy: typeof copy;
  serialise: typeof serialise;
  isAccount: typeof isAccount;
} = { read, usageKey, namedKey, fields, copy, serialise, isAccount };
