import type { DatabaseSync } from 'node:sqlite';

// Runs `work` in one SQLite transaction, rolled back if it throws. Inside a transaction already
// (the inbox store's `add`, whose caller appends the `routed` event within it), `work` joins it,
// and the outer one owns the commit and rollback.
export const atomically = <T>(db: DatabaseSync, work: () => T): T => {
  if (db.isTransaction) return work();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
};
