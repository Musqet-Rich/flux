import { chmodSync, closeSync, openSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { StartError } from '../start-error.ts';
import { claimRows } from './claim-rows.ts';
import { DamagedListError } from './damaged-list-error.ts';
import { NotStoredError } from './not-stored-error.ts';
import { OldListError } from './old-list-error.ts';
import type { Claim } from './standings.ts';

// The SQLite file of the member list, beside the log and not in it. A step may only add a table or
// a column that may be left out, as in the log's file: an older 3.x must be able to go on with it.

export interface StoredRecord {
  text: string;
  heard: number;
}

export interface Change {
  records: readonly StoredRecord[];
  claims: readonly Claim[];
  // What these members claimed is forgotten.
  settled: readonly string[];
}

export interface Stored {
  // The box whose list this is. Missing if nothing was ever stored.
  box: string | undefined;
  records: StoredRecord[];
  claims: Claim[];
}

export interface MembersFile {
  db: DatabaseSync;
  read: () => Stored;
  // The first one, for this box. All of it or nothing is stored, here and in `write`.
  begin: (box: string, first: StoredRecord) => void;
  write: (change: Change) => void;
  close: () => void;
}

// "FLXM", at byte 68 of the file, for `isOurFolder`.
const applicationId = 0x46_4c_58_4d;

// One before this was never released, and had another table of claims.
const version = 2;

// SQLite holds the columns of a primary key twice, and `integrity_check` compares the two. So a bit
// that goes wrong in a text shows when the file is opened.
const tables = `
  CREATE TABLE box (id TEXT NOT NULL) STRICT;
  CREATE TABLE records (text TEXT NOT NULL PRIMARY KEY, heard INTEGER NOT NULL) STRICT;
  ${claimRows.table}
  PRAGMA application_id = ${applicationId};
  PRAGMA user_version = ${version};`;

const diskFull = 13;

const inOneStep = (db: DatabaseSync, run: () => void): void => {
  try {
    db.exec('BEGIN IMMEDIATE');
    run();
    db.exec('COMMIT');
  } catch (error) {
    // SQLite has already undone it after some errors, a full disk among them.
    if (db.isTransaction) db.exec('ROLLBACK');
    const isFull = error instanceof Error && 'errcode' in error && error.errcode === diskFull;
    throw new NotStoredError(isFull, error);
  }
};

const insert = (db: DatabaseSync, { records, claims, settled }: Change): void => {
  const record = db.prepare('INSERT OR IGNORE INTO records (text, heard) VALUES (?, ?)');
  for (const { text, heard } of records) record.run(text, heard);
  claimRows.insert(db, claims);
  claimRows.forget(db, settled);
};

const isEmpty = (db: DatabaseSync): boolean =>
  db.prepare('SELECT 1 FROM sqlite_schema').get() === undefined;

// A list that this cannot read must never look like an empty one: that would let in whoever was
// removed. A later 3.x may count on, as all it may do is add.
const refuseOther = (db: DatabaseSync, path: string): void => {
  if (isEmpty(db)) return;
  const id = db.prepare('PRAGMA application_id').get()?.['application_id'];
  if (id !== applicationId) throw new DamagedListError(path);
  if (Number(db.prepare('PRAGMA user_version').get()?.['user_version']) < version) {
    throw new OldListError(path);
  }
};

const readAll = (db: DatabaseSync): Stored => {
  if (isEmpty(db)) return { box: undefined, records: [], claims: [] };
  return {
    box: String(db.prepare('SELECT id FROM box').get()?.['id']),
    records: db
      .prepare('SELECT text, heard FROM records ORDER BY rowid')
      .all()
      .map(({ text, heard }) => ({ text: String(text), heard: Number(heard) })),
    claims: claimRows.read(db),
  };
};

const open = (path: string): DatabaseSync => {
  // SQLite gives its side file the same mode.
  closeSync(openSync(path, 'a', 0o600));
  chmodSync(path, 0o600);
  // How long to wait for a program that has it open, such as a backup. All of fluxd waits with it.
  return new DatabaseSync(path, { timeout: 200 });
};

// SQLite's codes for a file in use, that may not be read or written, or that the disk fails on. All
// others when opening mean that the content is wrong.
const unusable = new Set([5, 6, 8, 10, 13, 14, 23]);

const explain = (error: unknown, path: string): StartError => {
  if (error instanceof StartError) return error;
  const code =
    error instanceof Error && 'errcode' in error && typeof error.errcode === 'number'
      ? error.errcode % 256
      : 0;
  return unusable.has(code)
    ? new StartError(`the member list ${path} cannot be used: SQLite error ${code}`)
    : new DamagedListError(path);
};

export const membersFile = (path: string): MembersFile => {
  const db = open(path);
  try {
    // A commit returns when the drive has it. On a Mac an ordinary fsync does not wait for that.
    // The large pages count for a new file only. A step that changes much then takes few writes.
    db.exec('PRAGMA page_size = 65536; PRAGMA synchronous = EXTRA; PRAGMA fullfsync = 1');
    const check = db.prepare('PRAGMA integrity_check').get();
    if (check?.['integrity_check'] !== 'ok') throw new DamagedListError(path);
    refuseOther(db, path);
    readAll(db);
  } catch (error) {
    db.close();
    throw explain(error, path);
  }
  return {
    db,
    read: () => readAll(db),
    begin: (box, first) => {
      inOneStep(db, () => {
        db.exec(tables);
        db.prepare('INSERT INTO box (id) VALUES (?)').run(box);
        insert(db, { records: [first], claims: [], settled: [] });
      });
    },
    write: (change) => {
      inOneStep(db, () => {
        insert(db, change);
      });
    },
    close: () => {
      db.close();
    },
  };
};
