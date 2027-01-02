import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

import { DamagedFileError } from './damaged-file-error.ts';
import { DiskFullError } from './disk-full-error.ts';
import { explaining } from './explaining.ts';
import { ForeignFileError } from './foreign-file-error.ts';
import { inOneStep } from './in-one-step.ts';

// Opening the SQLite file of the log, also on a full disk. Part of `log-file.ts`.

// "FLX3". A file of anything else is never touched.
const applicationId = 0x46_4c_58_33;

// Each step takes the file from one version number to the next. A step may only add a table or a
// column that may be left out. An older 3.x must be able to go on with the file of a newer one
// (2-messages-versions, 3.4, "Going back"), so a higher number than ours is no reason to refuse.
// On a full disk a file that lacks a step cannot be opened at all. So a table that can wait is made when it
// is first needed, and is no step (`intake-table.ts`).
const steps: readonly string[] = [
  `CREATE TABLE entries (
     log TEXT NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (log, seq)
   ) STRICT;
   CREATE TABLE clocks (box TEXT PRIMARY KEY, ahead INTEGER NOT NULL) STRICT;
   -- Places of damaged entries of which nobody had a good copy.
   CREATE TABLE lost (log TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (log, seq)) STRICT;`,
];

const numberOf = (row: Record<string, unknown> | undefined, name: string): number =>
  Number(row?.[name] ?? 0);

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
    if (explaining.codeOf(error) !== readOnly) throw error;
  } finally {
    db.close();
  }
};

interface SideFile {
  empty: () => void;
  // If the last try did not do it.
  tryAgain: () => void;
}

const sideFile = (db: DatabaseSync, wasEmptied: boolean): SideFile => {
  let isDone = wasEmptied;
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

const upgrade = (db: DatabaseSync, all: readonly string[]): void => {
  const from = read(db, 'user_version');
  if (from >= all.length) return;
  inOneStep(db, () => {
    for (const step of all.slice(from)) db.exec(step);
    db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${all.length}`);
  });
};

// As the file itself says, without SQLite, which would need a side file to look.
const saysItIsOurs = (path: string): boolean => {
  const said = Buffer.alloc(4);
  try {
    const at = openSync(path, 'r');
    try {
      readSync(at, said, 0, 4, 68);
    } finally {
      closeSync(at);
    }
  } catch {
    return false;
  }
  return said.readUInt32BE() === applicationId;
};

export interface Opened {
  db: DatabaseSync;
  side: SideFile;
  // It can only be read. To write, it has to be opened again.
  isFixed: boolean;
}

export interface OpenFile {
  first: Opened;
  // For one that is fixed, once there may be room.
  again: () => Opened;
}

const check = (path: string, db: DatabaseSync): void => {
  if (!isOurs(db)) throw new ForeignFileError(path);
  // Takes 0.2 seconds for 300 MB.
  const said = db.prepare('PRAGMA quick_check(1)').get()?.['quick_check'];
  if (said !== 'ok') throw new DamagedFileError(said);
};

// Every commit waits until the drive has it. On a Mac an ordinary fsync does not (1-log, 3.1).
const settings = `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
  PRAGMA fullfsync = 1; PRAGMA checkpoint_fullfsync = 1; PRAGMA secure_delete = ON;
  PRAGMA temp_store = MEMORY`;

const closingIfItFails = (db: DatabaseSync, prepare: () => Opened): Opened => {
  try {
    return prepare();
  } catch (error) {
    db.close();
    throw error;
  }
};

const openToWrite = (path: string, all: readonly string[]): Opened => {
  // It holds the chats and the key for notifications. SQLite gives its side files the same mode.
  closeSync(openSync(path, 'a', 0o600));
  refuseForeign(path);
  const db = new DatabaseSync(path);
  return closingIfItFails(db, () => {
    const side = sideFile(db, true);
    // Looks first: the settings may write.
    check(path, db);
    db.exec(settings);
    upgrade(db, all);
    // It may have been killed before it did this.
    side.empty();
    return { db, side, isFixed: false };
  });
};

// On a full disk SQLite can make no side file, which it needs even to read.
//
// - After a kill, one is there, with the last entries in it. Alone with the file, SQLite can do
//   without the second one. It can write as soon as there is room.
// - After a stop, all is in the file. If that is said to be fixed, SQLite needs no other.
//
// Only a file that lacks a step of this fluxd cannot be read so: what is new in it may be asked for.
const openOnFullDisk = (path: string, all: readonly string[], reason: DiskFullError): Opened => {
  if (!saysItIsOurs(path)) throw reason;
  const isFixed = (statSync(`${path}-wal`, { throwIfNoEntry: false })?.size ?? 0) === 0;
  const url = pathToFileURL(path);
  if (isFixed) url.searchParams.set('immutable', '1');
  const db = new DatabaseSync(url);
  return closingIfItFails(db, () => {
    db.exec(
      isFixed ? 'PRAGMA temp_store = MEMORY' : `PRAGMA locking_mode = EXCLUSIVE; ${settings}`,
    );
    check(path, db);
    if (read(db, 'user_version') < all.length) throw reason;
    return { db, side: sideFile(db, false), isFixed };
  });
};

// `write` is what tells whether the disk is full, for tests.
export const openFile = (path: string, all = steps, write = explaining.writeSome): OpenFile => {
  const again = (): Opened => explaining.run(path, () => openToWrite(path, all), write);
  const first = (): Opened => {
    try {
      return again();
    } catch (error) {
      if (error instanceof DiskFullError) return openOnFullDisk(path, all, error);
      throw error;
    }
  };
  return { first: explaining.run(path, first, write), again };
};
