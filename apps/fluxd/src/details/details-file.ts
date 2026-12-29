import { chmodSync, closeSync, openSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { DamagedFileError } from '../log/damaged-file-error.ts';
import { explaining } from '../log/explaining.ts';

// The SQLite file of the details, beside the log and not in it, so that it can be full or damaged
// without harm to the log (1-log, 2.1). A step may only add a table or a column that may be left
// out: an older 3.x must be able to go on with it (2-messages-versions, 3.4).

// "FLXD".
const applicationId = 0x46_4c_58_44;

// An agent chooses the ids of its calls, so two turns may have the same.
const tables = `
  BEGIN;
  CREATE TABLE tools (
    turn TEXT NOT NULL, id TEXT NOT NULL, session TEXT NOT NULL,
    name TEXT NOT NULL, title TEXT NOT NULL, state TEXT NOT NULL,
    input BLOB NOT NULL, output BLOB NOT NULL, PRIMARY KEY (turn, id)
  ) STRICT;
  CREATE INDEX tools_by_id ON tools (id);
  CREATE INDEX tools_by_session ON tools (session);
  PRAGMA application_id = ${applicationId};
  PRAGMA user_version = 1;
  COMMIT;`;

// Loses at most the last moments if the power fails, which harms nothing here, and so does not wait
// for the drive at each write. It does when SQLite empties the side file, which with calls of the
// largest size was seen to take up to half a second (1-log, 4).
const settings = `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
  PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY`;

const prepare = (db: DatabaseSync): void => {
  if (db.prepare('SELECT 1 FROM sqlite_schema').get() === undefined) {
    // Only before anything is in the file. Without it the file would never get smaller.
    db.exec(`PRAGMA auto_vacuum = INCREMENTAL; ${settings}; ${tables}`);
    return;
  }
  const id = db.prepare('PRAGMA application_id').get()?.['application_id'];
  if (id !== applicationId) throw new DamagedFileError('it is not a file of details');
  db.exec(settings);
};

const open = (path: string): DatabaseSync => {
  // It holds what agents have read. SQLite gives its side files the same mode.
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

// Out of the way of a new one. It takes the place of one from before, as these are large. Gives its
// new path.
const putAside = (path: string): string => {
  const aside = path.replace(/\.db$/u, '.damaged.db');
  for (const side of ['-wal', '-shm']) rmSync(`${path}${side}`, { force: true });
  renameSync(path, aside);
  return aside;
};

export const detailsFile = { open, isDamage, putAside };
