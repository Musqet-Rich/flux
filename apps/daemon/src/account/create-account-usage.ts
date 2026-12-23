import type { Ephemeral, FluxEvent, RateWindow, SessionAccount } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { atomically } from '../atomically.ts';
import { accountColumns } from './account-columns.ts';

// Which Claude account each session runs on and that account's latest usage windows, written
// here and read back with the session row (account-columns.ts). The account is read at each
// Claude spawn (for-agent.ts) and again with each `rate_limit` event, before its readings are
// filed: a `/login` takes effect inside agents already running, so the config as it is now is
// what the reading belongs to. The config is the box's one login, so a change seen for one
// session moves every other live Claude session that had an account too. Each reading replaces
// the account's whole set of windows, so the newest reading wins whichever session saw it and one
// account's window is never left beside another's; an empty reading replaces nothing. A reading's
// writes go in one transaction and its frames only after it commits, so a failure part way moves
// nobody and says nothing.
//
// An agent already running may answer with the old account's limits after a `/login`. A reading
// names no account, but its weekly reset gives it away: when that is another account's stored one
// and not this account's, the reading is filed under neither. An agent started since the login
// last changed can only be on the new account, so its readings are always filed: that is what puts
// right an account whose weekly reset is stored under another (they reset together, or an old
// reading slipped through), whose own readings would be refused for as long as it is.

export interface AccountSinks {
  // The account the agent is logged in as now (claude/claude-account-reader.ts).
  read: () => SessionAccount | null;
  emitEphemeral: (data: Ephemeral) => void;
}

export interface AccountUsage {
  // Wires the reader and the frame sink; until then nothing is read or sent (tests, `devices`).
  connect: (sinks: AccountSinks) => void;
  // A Claude agent is starting for the session.
  spawned: (session: string) => void;
  // Neither this nor `spawned` throws: a failure here is logged, never let stop the event's
  // broadcast, which this runs ahead of, or the spawn. Returns what to call once the event is
  // broadcast: devices fold every reading they see, so one filed under no account is put right by
  // restating the session's account after it.
  observe: (event: FluxEvent) => () => void;
  // Stores the account (null clears it) and, when it changed, sends `session.account`. Unread by
  // the daemon, which records through `spawned` and `observe`; the tests set accounts with it.
  record: (session: string, account: SessionAccount | null) => void;
}

// A column of the first reading, kept while the window is the same one, has a first reading and
// has not fallen below it (a correction), so a fall starts the rate over rather than stopping it.
const kept = (column: string): string =>
  `CASE WHEN account_usage.resets_at = excluded.resets_at AND account_usage.first_at IS NOT NULL
   AND excluded.utilisation >= account_usage.first_utilisation
   THEN account_usage.${column} ELSE excluded.${column} END`;

const statements = (db: DatabaseSync) => ({
  account: db.prepare('SELECT account FROM sessions WHERE session = ?'),
  setAccount: db.prepare('UPDATE sessions SET account = ? WHERE session = ?'),
  fields: db.prepare(`SELECT ${accountColumns.read} FROM sessions WHERE session = ?`),
  // The other live Claude sessions on some other account than the one now read.
  others: db.prepare(
    `SELECT session FROM sessions WHERE agent = 'claude' AND archived = 0
     AND account IS NOT NULL AND account IS NOT ? AND session != ?`,
  ),
  // A session now on a named account files under it, so what it kept under its own id goes.
  dropOwn: db.prepare('DELETE FROM account_usage WHERE key = ?'),
  // `WHERE` keeps the SELECT form of the upsert unambiguous to SQLite's parser as well as
  // selecting the row; a session that is gone writes nothing. The first reading since the window's
  // reset is kept beside the newest for the Spend page's projection (spend/spend-read.ts): a
  // new `resets_at` is a new window, which starts over at this reading.
  upsert: db.prepare(
    `INSERT INTO account_usage
       (key, name, utilisation, resets_at, read_at, first_utilisation, first_at)
     SELECT ${accountColumns.usageKey}, :name, :utilisation, :resetsAt, :readAt, :utilisation,
       :readAt FROM sessions WHERE session = :session
     ON CONFLICT (key, name) DO UPDATE SET utilisation = excluded.utilisation,
     resets_at = excluded.resets_at, read_at = excluded.read_at,
     first_utilisation = ${kept('first_utilisation')}, first_at = ${kept('first_at')}`,
  ),
  // The windows the newest reading left out (`names`, a JSON array, is what it had).
  dropRest: db.prepare(
    `DELETE FROM account_usage
     WHERE key = (SELECT ${accountColumns.usageKey} FROM sessions WHERE session = :session)
     AND name NOT IN (SELECT value FROM json_each(:names))`,
  ),
  // The named accounts whose weekly window resets at `resetsAt`, `own` marking the session's; no
  // rows for a session without a named account, whose key is its own id.
  weeklyAt: db.prepare(
    `SELECT u.key = ${accountColumns.usageKey} AS own FROM sessions, account_usage u
     WHERE sessions.session = :session AND ${accountColumns.usageKey} != sessions.session
     AND u.name = 'seven_day' AND u.resets_at = :resetsAt AND ${accountColumns.namedKey}`,
  ),
});

type Statements = ReturnType<typeof statements>;

// Stores the account; true when that changed it.
const store = (st: Statements, session: string, account: SessionAccount | null): boolean => {
  const stored = account === null ? null : accountColumns.serialise(account);
  const before = st.account.get(session);
  if (before === undefined || before['account'] === stored) return false;
  st.setAccount.run(stored, session);
  if (account?.email !== undefined) st.dropOwn.run(session);
  return true;
};

// The session's account and usage as they now read, restated whole.
const announce = (st: Statements, sinks: AccountSinks | null, session: string): void => {
  const row = st.fields.get(session);
  const fields = row === undefined ? {} : accountColumns.fields(row);
  sinks?.emitEphemeral({ type: 'session.account', session, ...fields });
};

// Whether the reading is another account's: its weekly reset is one stored for another and not
// the one stored for the session's own.
const isForeign = (st: Statements, session: string, windows: RateWindow[]): boolean => {
  const weekly = windows.find((w) => w.name === 'seven_day');
  if (weekly === undefined) return false;
  const matches = st.weeklyAt.all({ session, resetsAt: weekly.resetsAt });
  return matches.length > 0 && matches.every((row) => row['own'] === 0);
};

// Replaces the account's windows with the reading's.
const replace = (
  st: Statements,
  { session, readAt, windows }: { session: string; readAt: string; windows: RateWindow[] },
): void => {
  if (windows.length === 0) return;
  for (const { name, utilisation, resetsAt } of windows)
    st.upsert.run({ name, utilisation, resetsAt, readAt, session });
  st.dropRest.run({ session, names: JSON.stringify(windows.map((w) => w.name)) });
};

const nothing = (): void => {};

const logFailure = (error: unknown): void => {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`flux daemon: account usage not filed: ${reason}`);
};

// Reads the login for a session and moves the live ones with it.
const logins = (st: Statements) => {
  // The sessions whose running agent started on the account now stored for them. In memory only:
  // after a restart a reading is checked until its agent starts again.
  const sure = new Set<string>();
  // The login now, for this session and, when it moved, for the other live ones: the sessions
  // whose account changed, this one last.
  const refresh = (sinks: AccountSinks | null, session: string): string[] => {
    if (sinks === null) return [];
    const account = sinks.read();
    if (!store(st, session, account)) return [];
    const stored = account === null ? null : accountColumns.serialise(account);
    const others = st.others.all(stored, session).map((row) => String(row['session']));
    const changed = [...others.filter((other) => store(st, other, account)), session];
    for (const moved of changed) sure.delete(moved);
    return changed;
  };
  const started = (sinks: AccountSinks | null, session: string): string[] => {
    const changed = refresh(sinks, session);
    sure.add(session);
    return changed;
  };
  return { refresh, started, isSure: (session: string): boolean => sure.has(session) };
};

export const createAccountUsage = (db: DatabaseSync): AccountUsage => {
  const st = statements(db);
  const login = logins(st);
  let sinks: AccountSinks | null = null;
  const say = (sessions: string[]): void => {
    for (const session of sessions) announce(st, sinks, session);
  };
  const guarded = (work: () => string[]): void => {
    try {
      say(atomically(db, work));
    } catch (error) {
      logFailure(error);
    }
  };
  return {
    connect: (given) => {
      sinks = given;
    },
    spawned: (session) => {
      guarded(() => login.started(sinks, session));
    },
    observe: (event) => {
      if (!fluxEvent.isKnown(event) || event.type !== 'rate_limit') return nothing;
      const { session, ts: readAt } = event;
      let filed = true;
      guarded(() => {
        const changed = login.refresh(sinks, session);
        const { windows } = event.payload;
        filed = login.isSure(session) || !isForeign(st, session, windows);
        if (filed) replace(st, { session, readAt, windows });
        return changed;
      });
      if (filed) return nothing;
      return () => {
        guarded(() => [session]);
      };
    },
    record: (session, account) => {
      if (store(st, session, account)) announce(st, sinks, session);
    },
  };
};
