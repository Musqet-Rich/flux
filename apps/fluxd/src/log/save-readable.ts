import { ids } from '@flux/protocol';
import { statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

import { explaining } from './explaining.ts';
import { intakeTable } from './intake-table.ts';
import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

// Takes what can still be read of a damaged log into a new file. Part of `mend.ts`.
//
// A damaged page takes some rows with it, and what comes after them can mostly be read. An entry of
// which only the number is known by what stands around it is put in as a damaged one: then the other
// boxes are asked for it, and if none has it, it is counted as lost (1-log, 2.4).

type Row = Record<string, unknown>;

// `row` is nothing where none could be read.
type Take = (row: Row | undefined) => void;

// No entry takes less room than this, not even one without a text: the name of its log is there
// twice, and starts with the id of a box.
const leastEntry = 60;

// How many rows a table can have at most. Never by a number that stands in the file: a damaged one
// may be too low, which would leave rows out, or so high that this takes for ever. The other tables
// are small, and are asked for just as many numbers all the same, which makes all of this take
// several times as long: some 8 seconds for 85 MB.
const mostRows = (path: string): number => {
  const sizes = [path, `${path}-wal`].map(
    (file) => statSync(file, { throwIfNoEntry: false })?.size ?? 0,
  );
  return Math.ceil(sizes.reduce((sum, size) => sum + size, 0) / leastEntry);
};

// Each row by its number, in the order in which they came, so that a damaged page hides only its own.
const readRows = (db: DatabaseSync, table: string, most: number, take: Take): void => {
  const one = db.prepare(`SELECT * FROM ${table} WHERE rowid = ?`);
  for (let at = 1; at <= most; at += 1) {
    let row: Row | undefined;
    try {
      row = one.get(at);
    } catch (error) {
      explaining.mustBeDamage(error);
    }
    take(row);
  }
};

const saveEntries = (db: DatabaseSync, most: number, { sql }: LogFile): void => {
  const last = new Map<string, number>();
  const put = (log: string, seq: number, text: string): void => {
    sql('INSERT INTO entries (log, seq, text) VALUES (?, ?, ?)').run(log, seq, text);
    last.set(log, seq);
  };
  // Every number that is missing had a row, and that came before the row of the next number. So
  // there are never more to fill in than rows that could not be read, whatever a number says.
  let unread = 0;
  readRows(db, 'entries', most, (row = {}) => {
    const { log, seq, text } = row;
    const next = (last.get(String(log)) ?? 0) + 1;
    const isGood = stored.read(row) !== undefined;
    if (typeof log !== 'string' || typeof seq !== 'number' || !ids.isLog(log)) {
      unread += 1;
    } else if (isGood && seq >= next && seq - next <= unread) {
      unread -= seq - next;
      for (let missing = next; missing < seq; missing += 1) put(log, missing, '');
      put(log, seq, String(text));
    } else if (!isGood && seq === next) {
      put(log, seq, '');
    } else {
      unread += 1;
    }
  });
};

// `path` is the file that `db` reads.
export const saveReadable = (db: DatabaseSync, path: string, file: LogFile): void => {
  const { sql } = file;
  const most = mostRows(path);
  saveEntries(db, most, file);
  readRows(db, 'lost', most, ({ log, seq } = {}) => {
    if (typeof log !== 'string' || typeof seq !== 'number') return;
    sql('INSERT OR IGNORE INTO lost VALUES (?, ?)').run(log, seq);
  });
  readRows(db, 'clocks', most, ({ box, ahead } = {}) => {
    if (typeof box !== 'string' || typeof ahead !== 'number') return;
    sql('INSERT OR IGNORE INTO clocks VALUES (?, ?)').run(box, ahead);
  });
  if (!intakeTable.isThere(db)) return;
  intakeTable.make(file.db);
  readRows(db, 'intake', most, ({ box, day, logs, bytes } = {}) => {
    if (typeof box !== 'string' || typeof day !== 'number') return;
    if (typeof logs !== 'number' || typeof bytes !== 'number') return;
    sql('INSERT INTO intake VALUES (?, ?, ?, ?)').run(box, day, logs, bytes);
  });
};
