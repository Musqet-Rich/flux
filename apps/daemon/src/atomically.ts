import type { DatabaseSync } from 'node:sqlite';

// Runs `work` in one SQLite transaction, rolled back if it throws. Inside a transaction already
// (the inbox store's `add`, whose caller appends the `routed` event within it), `work` runs in a
// savepoint, so a throw that the outer code catches undoes only `work`'s writes. A rollback is
// skipped when SQLite has already rolled back by itself, so the original error is the one thrown.

const nested = <T>(db: DatabaseSync, work: () => T): T => {
  db.exec('SAVEPOINT atomically');
  try {
    const result = work();
    db.exec('RELEASE atomically');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK TO atomically; RELEASE atomically');
    throw error;
  }
};

export const atomically = <T>(db: DatabaseSync, work: () => T): T => {
  if (db.isTransaction) return nested(db, work);
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
};
