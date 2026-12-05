import type { Ephemeral, FluxEvent, SessionAccount } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { accountColumns } from './account-columns.ts';

// Which Claude account each session runs on and that account's latest usage windows, written
// here and read back with the session row (account-columns.ts). The account is read at each
// Claude spawn (for-agent.ts) and again with each `rate_limit` event, before its readings are
// filed: a `/login` takes effect inside agents already running, so the config as it is now is
// what the reading belongs to. Each reading replaces that window's under the session's account,
// so the newest of each wins whichever session saw it; windows an event leaves out stay.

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
  observe: (event: FluxEvent) => void;
  // Stores the account (null clears it) and, when it changed, sends `session.account`.
  record: (session: string, account: SessionAccount | null) => void;
}

const statements = (db: DatabaseSync) => ({
  account: db.prepare('SELECT account FROM sessions WHERE session = ?'),
  setAccount: db.prepare('UPDATE sessions SET account = ? WHERE session = ?'),
  fields: db.prepare(`SELECT ${accountColumns.read} FROM sessions WHERE session = ?`),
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

export const createAccountUsage = (db: DatabaseSync): AccountUsage => {
  const st = statements(db);
  let sinks: AccountSinks | null = null;
  // Stores the account; true when that changed it.
  const store = (session: string, account: SessionAccount | null): boolean => {
    const stored = account === null ? null : accountColumns.serialise(account);
    const before = st.account.get(session);
    if (before === undefined || before['account'] === stored) return false;
    st.setAccount.run(stored, session);
    if (account?.email !== undefined) st.dropOwn.run(session);
    return true;
  };
  // The session's account and usage as they now read, restated whole.
  const announce = (session: string): void => {
    const row = st.fields.get(session);
    const fields = row === undefined ? {} : accountColumns.fields(row);
    sinks?.emitEphemeral({ type: 'session.account', session, ...fields });
  };
  const refresh = (session: string): boolean => sinks !== null && store(session, sinks.read());
  return {
    connect: (given) => {
      sinks = given;
    },
    spawned: (session) => {
      if (refresh(session)) announce(session);
    },
    // The frame goes after the readings are filed, so it carries them.
    observe: (event) => {
      if (!fluxEvent.isKnown(event) || event.type !== 'rate_limit') return;
      const changed = refresh(event.session);
      for (const w of event.payload.windows) {
        st.upsert.run(w.name, w.utilisation, w.resetsAt, event.session);
      }
      if (changed) announce(event.session);
    },
    record: (session, account) => {
      if (store(session, account)) announce(session);
    },
  };
};
