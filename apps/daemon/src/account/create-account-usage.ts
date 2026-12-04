import type { FluxEvent, SessionAccount } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { accountColumns } from './account-columns.ts';

// Which Claude account each session runs on and that account's latest usage windows, written
// here and read back with the session row (account-columns.ts). The account is recorded at each
// Claude spawn (for-agent.ts); every `rate_limit` event any session logs replaces the readings of
// the windows it names under that session's account, so the newest reading of each window wins
// whichever session saw it. An event naming one window leaves the others as last read.

export interface AccountUsage {
  // Null clears it: the agent is no longer known to run on an account.
  record: (session: string, account: SessionAccount | null) => void;
  observe: (event: FluxEvent) => void;
}

export const createAccountUsage = (db: DatabaseSync): AccountUsage => {
  const setAccount = db.prepare('UPDATE sessions SET account = ? WHERE session = ?');
  // `WHERE` keeps the SELECT form of the upsert unambiguous to SQLite's parser as well as
  // selecting the row; a session that is gone writes nothing.
  const upsert = db.prepare(
    `INSERT INTO account_usage (key, name, utilisation, resets_at)
     SELECT ${accountColumns.usageKey}, ?, ?, ? FROM sessions WHERE session = ?
     ON CONFLICT (key, name) DO UPDATE SET utilisation = excluded.utilisation,
     resets_at = excluded.resets_at`,
  );
  return {
    record: (session, account) => {
      setAccount.run(account === null ? null : accountColumns.serialise(account), session);
    },
    observe: (event) => {
      if (!fluxEvent.isKnown(event) || event.type !== 'rate_limit') return;
      for (const w of event.payload.windows) {
        upsert.run(w.name, w.utilisation, w.resetsAt, event.session);
      }
    },
  };
};
