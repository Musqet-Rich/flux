import { ids } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { explaining } from './explaining.ts';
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

// No entry takes less room than this, with the name of its log in it twice.
const leastEntry = 100;

// How many entries there can be at most. A damaged page can make SQLite name too low a last one.
const mostEntries = (db: DatabaseSync): number => {
  const row = db
    .prepare('SELECT page_count * page_size AS size FROM pragma_page_count, pragma_page_size')
    .get();
  return Math.ceil(Number(row?.['size']) / leastEntry);
};

// Of a table that is small, and whose rows may be lost.
const lastRow = (db: DatabaseSync, table: string): number => {
  try {
    return Number(db.prepare(`SELECT max(rowid) AS last FROM ${table}`).get()?.['last'] ?? 0);
  } catch (error) {
    explaining.mustBeDamage(error);
    return 0;
  }
};

// Each row by its number, in the order in which they came, so that a damaged page hides only its own.
const readRows = (db: DatabaseSync, table: string, last: number, take: Take): void => {
  const one = db.prepare(`SELECT * FROM ${table} WHERE rowid = ?`);
  for (let at = 1; at <= last; at += 1) {
    let row: Row | undefined;
    try {
      row = one.get(at);
    } catch (error) {
      explaining.mustBeDamage(error);
    }
    take(row);
  }
};

const saveEntries = (db: DatabaseSync, { sql }: LogFile): void => {
  const last = new Map<string, number>();
  const put = (log: string, seq: number, text: string): void => {
    sql('INSERT INTO entries (log, seq, text) VALUES (?, ?, ?)').run(log, seq, text);
    last.set(log, seq);
  };
  // Every number that is missing had a row, and that came before the row of the next number. So
  // there are never more to fill in than rows that could not be read, whatever a number says.
  let unread = 0;
  readRows(db, 'entries', mostEntries(db), (row = {}) => {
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

export const saveReadable = (db: DatabaseSync, file: LogFile): void => {
  const { sql } = file;
  saveEntries(db, file);
  readRows(db, 'lost', lastRow(db, 'lost'), ({ log, seq } = {}) => {
    if (typeof log !== 'string' || typeof seq !== 'number') return;
    sql('INSERT OR IGNORE INTO lost VALUES (?, ?)').run(log, seq);
  });
  readRows(db, 'clocks', lastRow(db, 'clocks'), ({ box, ahead } = {}) => {
    if (typeof box !== 'string' || typeof ahead !== 'number') return;
    sql('INSERT OR IGNORE INTO clocks VALUES (?, ?)').run(box, ahead);
  });
};
