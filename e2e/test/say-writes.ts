import { basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Loaded into a built program before it starts: says how each file of SQLite was written, at the
// moment it is closed, so whatever changed that on the way is seen as well. One that cannot write has
// nothing to wait for, and SQLite itself says so.
const { close } = Object.getOwnPropertyDescriptors(DatabaseSync.prototype);
const pragmas = ['synchronous', 'fullfsync', 'checkpoint_fullfsync'];
if (!close.value) throw new TypeError('SQLite has no close');
const SQLITE_READONLY = 8;
const canWrite = (db: DatabaseSync): boolean => {
  // The lock on the data folder is one that never ends.
  if (db.isTransaction) return true;
  db.exec('BEGIN');
  try {
    db.exec('CREATE TABLE written (at)');
    return true;
  } catch (error) {
    if (error instanceof Error && 'errcode' in error && error.errcode === SQLITE_READONLY) {
      return false;
    }
    throw error;
  } finally {
    db.exec('ROLLBACK');
  }
};
const value = new Proxy(close.value, {
  apply: (real, db: DatabaseSync) => {
    const values = pragmas.map((name) => db.prepare(`PRAGMA ${name}`).get()?.[name]);
    const how = canWrite(db) ? values.join(' ') : 'only reads';
    process.stdout.write(`${basename(db.location() ?? '')} ${how}\n`);
    Reflect.apply(real, db, []);
  },
});
Object.defineProperty(DatabaseSync.prototype, 'close', { ...close, value });
