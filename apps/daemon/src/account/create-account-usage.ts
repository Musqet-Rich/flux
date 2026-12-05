import type { Ephemeral, FluxEvent, SessionAccount } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { accountColumns } from './account-columns.ts';

// Which Claude account each session runs on and that account's latest usage windows, written
// here and read back with the session row (account-columns.ts). The account is read at each
// Claude spawn (for-agent.ts) and again with each `rate_limit` event, before its readings are
// filed: a `/login` takes effect inside agents already running, so the config as it is now is
// what the reading belongs to. The config is the box's one login, so a change seen for one
// session moves every other live Claude session that had an account too. Each reading replaces
// that window's under the session's account, so the newest of each wins whichever session saw
// it; windows an event leaves out stay.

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
  // broadcast, which this runs ahead of, or the spawn.
  observe: (event: FluxEvent) => void;
  // Stores the account (null clears it) and, when it changed, sends `session.account`.
  record: (session: string, account: SessionAccount | null) => void;
}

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
  // selecting the row; a session that is gone writes nothing.
  upsert: db.prepare(
    `INSERT INTO account_usage (key, name, utilisation, resets_at)
     SELECT ${accountColumns.usageKey}, ?, ?, ? FROM sessions WHERE session = ?
     ON CONFLICT (key, name) DO UPDATE SET utilisation = excluded.utilisation,
     resets_at = excluded.resets_at`,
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

const logFailure = (error: unknown): void => {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`flux daemon: account usage not filed: ${reason}`);
};

export const createAccountUsage = (db: DatabaseSync): AccountUsage => {
  const st = statements(db);
  let sinks: AccountSinks | null = null;
  const record = (session: string, account: SessionAccount | null): void => {
    if (store(st, session, account)) announce(st, sinks, session);
  };
  // The login now, for this session and, when it moved, for the others; true when it moved.
  const refresh = (session: string): boolean => {
    if (sinks === null) return false;
    const account = sinks.read();
    if (!store(st, session, account)) return false;
    const stored = account === null ? null : accountColumns.serialise(account);
    for (const row of st.others.all(stored, session)) record(String(row['session']), account);
    return true;
  };
  const file = (event: FluxEvent): void => {
    if (!fluxEvent.isKnown(event) || event.type !== 'rate_limit') return;
    const changed = refresh(event.session);
    for (const w of event.payload.windows) {
      st.upsert.run(w.name, w.utilisation, w.resetsAt, event.session);
    }
    // After the readings are filed, so the frame carries them.
    if (changed) announce(st, sinks, event.session);
  };
  return {
    connect: (given) => {
      sinks = given;
    },
    spawned: (session) => {
      try {
        if (refresh(session)) announce(st, sinks, session);
      } catch (error) {
        logFailure(error);
      }
    },
    observe: (event) => {
      try {
        file(event);
      } catch (error) {
        logFailure(error);
      }
    },
    record,
  };
};
