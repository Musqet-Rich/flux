import { closeSync, openSync, rmSync, writeFileSync } from 'node:fs';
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
  // After a step that took something away for good. SQLite writes over it in the file, but only once
  // it moves the step there, and the side file has the old text until then. If the disk is full or
  // somebody else is reading the file, the step still stands, and this is tried again after each
  // later one and at the next start.
  wipe: () => void;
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

// SQLite's own code, whatever it adds above the low byte.
const codeOf = (error: unknown): number =>
  error instanceof Error && 'errcode' in error && typeof error.errcode === 'number'
    ? error.errcode % 256
    : 0;

// As much as this, since a little may still fit where SQLite has failed already.
const writeSome = (path: string): void => {
  writeFileSync(path, Buffer.alloc(1_048_576));
};

// As Node says it.
const saysNoRoom = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOSPC';

const hasNoRoom = (path: string, write: typeof writeSome): boolean => {
  const probe = `${path}-room`;
  try {
    write(probe);
    return false;
  } catch (error) {
    return saysNoRoom(error);
  } finally {
    rmSync(probe, { force: true });
  }
};

// SQLITE_FULL says so itself. If there is no room for a side file, SQLite only says SQLITE_IOERR or
// SQLITE_CANTOPEN, depending on the file system.
const full = 13;
const perhapsFull = new Set([10, 14]);

const explain = (error: unknown, path: string, write: typeof writeSome): unknown => {
  const code = codeOf(error);
  return code === full || saysNoRoom(error) || (perhapsFull.has(code) && hasNoRoom(path, write))
    ? new DiskFullError(error)
    : error;
};

const explaining = <T>(path: string, run: () => T, write = writeSome): T => {
  try {
    return run();
  } catch (error) {
    throw explain(error, path, write);
  }
};

const read = (db: DatabaseSync, name: string): number =>
  numberOf(db.prepare(`PRAGMA ${name}`).get(), name);

const isOurs = (db: DatabaseSync): boolean => {
  const id = read(db, 'application_id');
  if (id !== 0) return id === applicationId;
  return numberOf(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get(), 'n') === 0;
};

// SQLITE_READONLY: something was cut off in the middle of a write, such as the first start of fluxd,
// and only a connection that can write may put that right.
const readOnly = 8;

// By a connection that cannot write: closing any other would move what is in the side file of a
// database into it. If that is not enough to tell, the ordinary connection looks again.
const refuseForeign = (path: string): void => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (!isOurs(db)) throw new ForeignFileError(path);
  } catch (error) {
    if (codeOf(error) !== readOnly) throw error;
  } finally {
    db.close();
  }
};

interface SideFile {
  empty: () => void;
  // If the last try did not do it.
  tryAgain: () => void;
}

const sideFile = (db: DatabaseSync): SideFile => {
  let isDone = true;
  const empty = (): void => {
    isDone = false;
    // No error, only this answer, while another connection reads the file.
    isDone = numberOf(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get(), 'busy') === 0;
  };
  return {
    empty,
    tryAgain: () => {
      if (isDone) return;
      try {
        empty();
      } catch {
        // It stays to be done. The step before this is stored all the same.
      }
    },
  };
};

const inOneStep = <T>(db: DatabaseSync, run: () => T): T => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // SQLite has already undone it after some errors, a full disk among them.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
};

const upgrade = (file: LogFile, all: readonly string[]): void => {
  const from = read(file.db, 'user_version');
  if (from >= all.length) return;
  file.inOneStep(() => {
    for (const step of all.slice(from)) file.db.exec(step);
    file.db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${all.length}`);
  });
};

const open = (path: string, all: readonly string[]): LogFile => {
  // It holds the chats and the key for notifications. SQLite gives its side files the same mode.
  closeSync(openSync(path, 'a', 0o600));
  refuseForeign(path);
  const db = new DatabaseSync(path);
  const statements = new Map<string, StatementSync>();
  const side = sideFile(db);
  const file: LogFile = {
    db,
    sql: (text) => {
      const known = statements.get(text) ?? db.prepare(text);
      statements.set(text, known);
      return known;
    },
    inOneStep: (run) =>
      explaining(path, () => {
        const result = inOneStep(db, run);
        side.tryAgain();
        return result;
      }),
    wipe: () => {
      explaining(path, side.empty);
    },
  };
  try {
    if (!isOurs(db)) throw new ForeignFileError(path);
    // Every commit waits until the drive has it. On a Mac an ordinary fsync does not (1-log, 3.1).
    db.exec(
      `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
       PRAGMA fullfsync = 1; PRAGMA checkpoint_fullfsync = 1; PRAGMA secure_delete = ON`,
    );
    // It may have been killed before `wipe`.
    file.wipe();
    upgrade(file, all);
  } catch (error) {
    db.close();
    throw error;
  }
  return file;
};

// `write` is what tells whether the disk is full, for tests.
export const logFile = (path: string, all = steps, write = writeSome): LogFile =>
  explaining(path, () => open(path, all), write);
