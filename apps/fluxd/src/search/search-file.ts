import { chmodSync, closeSync, openSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { DamagedFileError } from '../log/damaged-file-error.ts';
import { explaining } from '../log/explaining.ts';

// The SQLite file of the search index, beside the log. All of it can be made again from the log, so
// one that is damaged, or that another way of reading words made, is deleted.

// "FLXS".
const applicationId = 0x46_4c_58_53;
// Another one after any change of the tables or of `indexWords`.
const format = 1;
// Which letters are capitals, and of what, may change with it.
const madeBy = `${String(format)} ${process.versions['unicode'] ?? ''}`;

// - `logs`: up to which number each log is in the index.
// - `texts`: `id` goes by the stamp, so the newest have the highest. `shard`: which table has its
//   words.
// - `shards`: how much text is in each. SQLite rewrites such a table now and then. In a large one that
//   takes a quarter of a second, in which fluxd would stand still, so there are many small ones.
// - `left_out`: sessions that are about to be erased, so their words are gone from here.
const tables = `
  BEGIN;
  CREATE TABLE logs (n INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, done INTEGER NOT NULL) STRICT;
  CREATE TABLE sessions (n INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
  CREATE TABLE texts (
    id INTEGER PRIMARY KEY, log INTEGER NOT NULL, seq INTEGER NOT NULL, session INTEGER NOT NULL,
    shard INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX texts_by_session ON texts (session);
  CREATE TABLE shards (n INTEGER PRIMARY KEY, size INTEGER NOT NULL) STRICT;
  CREATE TABLE left_out (session TEXT PRIMARY KEY) STRICT;
  CREATE TABLE made (by TEXT NOT NULL) STRICT;
  PRAGMA application_id = ${String(applicationId)};
  COMMIT;`;

// May lose the last moments if the power fails, which are then read again. The side file is emptied by
// `rest`, a little at a time.
const settings = `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
  PRAGMA wal_autocheckpoint = 0; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY`;

const prepare = (db: DatabaseSync): void => {
  if (db.prepare('SELECT 1 FROM sqlite_schema').get() === undefined) {
    db.exec(`PRAGMA auto_vacuum = INCREMENTAL; ${settings}; ${tables}`);
    db.prepare('INSERT INTO made VALUES (?)').run(madeBy);
    return;
  }
  const id = db.prepare('PRAGMA application_id').get()?.['application_id'];
  if (id !== applicationId) throw new DamagedFileError('it is not a search index');
  if (db.prepare('SELECT by FROM made').get()?.['by'] !== madeBy) {
    throw new DamagedFileError('another fluxd made it');
  }
  db.exec(settings);
};

const open = (path: string): DatabaseSync => {
  // It holds words of the chats. SQLite gives its side files the same mode.
  closeSync(openSync(path, 'a', 0o600));
  chmodSync(path, 0o600);
  const db = new DatabaseSync(path);
  try {
    prepare(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};

const isDamage = (error: unknown): boolean => {
  if (error instanceof DamagedFileError) return true;
  try {
    explaining.mustBeDamage(error);
    return true;
  } catch {
    return false;
  }
};

const remove = (path: string): void => {
  for (const side of ['', '-wal', '-shm']) rmSync(`${path}${side}`, { force: true });
};

export const searchFile: {
  open: typeof open;
  isDamage: typeof isDamage;
  remove: typeof remove;
} = { open, isDamage, remove };
