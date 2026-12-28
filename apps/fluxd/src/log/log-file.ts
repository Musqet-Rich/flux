import { closeSync, openSync } from 'node:fs';
import type { StatementSync } from 'node:sqlite';
import { DatabaseSync } from 'node:sqlite';

import { DiskFullError } from './disk-full-error.ts';
import { ForeignFileError } from './foreign-file-error.ts';

// The SQLite file of the log. `entries` and `clocks` are what it is for. Every table whose name
// starts with `d_` is worked out from the entries and may be thrown away (1-log, 2.4).

export interface LogFile {
  db: DatabaseSync;
  // Prepares each statement once.
  sql: (text: string) => StatementSync;
  // All or nothing, and once it returns the drive has the data.
  inOneStep: <T>(run: () => T) => T;
}

// "FLX3". A file of anything else is never touched.
const applicationId = 0x46_4c_58_33;

// Each step takes the file from one version number to the next. A step may only add a table or a
// column that may be left out. An older 3.x must be able to go on with the file of a newer one
// (2-messages-versions, 3.4, "Going back"), so a higher number than ours is no reason to refuse.
const steps: readonly string[] = [
  `CREATE TABLE entries (
     log TEXT NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (log, seq)
   ) STRICT;
   CREATE TABLE clocks (box TEXT PRIMARY KEY, ahead INTEGER NOT NULL) STRICT;`,
];

const numberOf = (row: Record<string, unknown> | undefined, name: string): number =>
  Number(row?.[name] ?? 0);

const isDiskFull = (error: unknown): boolean =>
  // The low byte is SQLite's own code, whatever it adds above. 13 is SQLITE_FULL.
  error instanceof Error &&
  'errcode' in error &&
  typeof error.errcode === 'number' &&
  error.errcode % 256 === 13;

const read = (db: DatabaseSync, name: string): number =>
  numberOf(db.prepare(`PRAGMA ${name}`).get(), name);

const isOurs = (db: DatabaseSync): boolean => {
  const id = read(db, 'application_id');
  if (id !== 0) return id === applicationId;
  return numberOf(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get(), 'n') === 0;
};

const upgrade = (file: LogFile, all: readonly string[]): void => {
  const from = read(file.db, 'user_version');
  if (from >= all.length) return;
  file.inOneStep(() => {
    for (const step of all.slice(from)) file.db.exec(step);
    file.db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${all.length}`);
  });
};

export const logFile = (path: string, all: readonly string[] = steps): LogFile => {
  // It holds the chats and the key for notifications. SQLite gives its side files the same mode.
  closeSync(openSync(path, 'a', 0o600));
  const db = new DatabaseSync(path);
  const statements = new Map<string, StatementSync>();
  const file: LogFile = {
    db,
    sql: (text) => {
      const known = statements.get(text) ?? db.prepare(text);
      statements.set(text, known);
      return known;
    },
    inOneStep: (run) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = run();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        // SQLite has already undone it after some errors, a full disk among them.
        if (db.isTransaction) db.exec('ROLLBACK');
        throw isDiskFull(error) ? new DiskFullError(error) : error;
      }
    },
  };
  try {
    if (!isOurs(db)) throw new ForeignFileError(path);
    // Every commit waits until the drive has it. On a Mac an ordinary fsync does not (1-log, 3.1).
    db.exec(
      `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
       PRAGMA fullfsync = 1; PRAGMA checkpoint_fullfsync = 1`,
    );
    upgrade(file, all);
  } catch (error) {
    db.close();
    throw error;
  }
  return file;
};
