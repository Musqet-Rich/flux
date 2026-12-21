import type { DatabaseSync } from 'node:sqlite';

import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// The background PR waits of a daemon before ADR 0063 (ADR 0058, the `pr_wake` table) become PR
// subscriptions (§ 7): each pending wait's session is made an owner of its PR, as if it had read
// it with flux_pr, so what the wait was for (a review, the checks, a merge) still wakes it. Run
// once the poller has started, so the rows join the watch list it read back; then the table is
// dropped, so a second start finds nothing to do. A row that does not name a PR, or one the watch
// list refuses, is skipped, and a table that cannot be read or dropped is left for the next start:
// a wait lost costs a missed wake, never the daemon's start.

const exists = (db: DatabaseSync): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pr_wake'").get() !==
  undefined;

const upgrade = (db: DatabaseSync, watch: (session: string, ref: PrRef) => void): number => {
  if (!exists(db)) return 0;
  const rows = db.prepare('SELECT session, repo, number FROM pr_wake ORDER BY rowid').all();
  const refs = rows.flatMap((row) => {
    const ref = prPollerRef.parse(String(row['repo']), Number(row['number']));
    return ref === null ? [] : [{ session: String(row['session']), ref }];
  });
  for (const { session, ref } of refs) {
    try {
      watch(session, ref);
    } catch (error) {
      console.error(
        `flux daemon: PR wait of ${session} not kept as a subscription: ${String(error)}`,
      );
    }
  }
  db.exec('DROP TABLE pr_wake');
  return refs.length;
};

const run = (db: DatabaseSync, watch: (session: string, ref: PrRef) => void): number => {
  try {
    return upgrade(db, watch);
  } catch (error) {
    console.error(`flux daemon: PR waits not upgraded: ${String(error)}`);
    return 0;
  }
};

export const prWakeUpgrade: { run: typeof run } = { run };
