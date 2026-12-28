import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DamagedFileError } from './damaged-file-error.ts';
import { explaining } from './explaining.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';

// Opens the log also if the disk has damaged its file. What can still be read of it goes into a new
// file, the other boxes have the rest, and the damaged one is put aside and never deleted.

const sides = ['-wal', '-shm'];

const removeAll = (path: string): void => {
  for (const end of ['', ...sides]) rmSync(path + end, { force: true });
};

type Row = Record<string, unknown>;

// A drive that cannot be read now may be read later. Then the file must stay in its place.
const mustBeDamage = (error: unknown): void => {
  if (explaining.isUnread(error)) throw error;
};

// Up to where the damage begins. In the order in which they came, so each log is unbroken up to
// some number.
const readRows = (db: DatabaseSync, table: string, take: (row: Row) => void): void => {
  const rows = db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate();
  const next = (): Row | undefined => {
    try {
      const { done, value } = rows.next();
      return done === true ? undefined : value;
    } catch (error) {
      mustBeDamage(error);
      return undefined;
    }
  };
  for (let row = next(); row !== undefined; row = next()) take(row);
};

const save = (db: DatabaseSync, { sql }: LogFile): void => {
  const last = new Map<string, number>();
  readRows(db, 'entries', ({ log, seq, text }) => {
    if (typeof log !== 'string' || typeof seq !== 'number' || typeof text !== 'string') return;
    // The number may be damaged too, and everything below the last one counts as held.
    if (seq !== (last.get(log) ?? 0) + 1) return;
    sql('INSERT INTO entries (log, seq, text) VALUES (?, ?, ?)').run(log, seq, text);
    last.set(log, seq);
  });
  readRows(db, 'lost', ({ log, seq }) => {
    if (typeof log !== 'string' || typeof seq !== 'number') return;
    sql('INSERT OR IGNORE INTO lost VALUES (?, ?)').run(log, seq);
  });
  readRows(db, 'clocks', ({ box, ahead }) => {
    if (typeof box !== 'string' || typeof ahead !== 'number') return;
    sql('INSERT OR IGNORE INTO clocks VALUES (?, ?)').run(box, ahead);
  });
};

const openToRead = (path: string): DatabaseSync | undefined => {
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    // Throws if its list of tables is damaged.
    db.prepare(
      `SELECT (SELECT count(*) FROM entries WHERE 0), (SELECT count(*) FROM lost WHERE 0),
         (SELECT count(*) FROM clocks WHERE 0)`,
    );
    return db;
  } catch (error) {
    mustBeDamage(error);
    return undefined;
  }
};

const makeFresh = (path: string, fresh: string): void => {
  const file = logFile(fresh);
  const old = openToRead(path);
  try {
    if (old !== undefined) {
      file.inOneStep(() => {
        save(old, file);
      });
      // Closing would say nothing if there is no room to move it there, and only the file itself is
      // to be renamed.
      file.wipe();
    }
  } finally {
    old?.close();
    file.db.close();
  }
};

const mark = '.damaged-';

// Its side files first: a new file must never meet them.
const putAside = (path: string): void => {
  let count = 1;
  const name = (): string => `${path}${mark}${count}`;
  while (['', ...sides].some((end) => existsSync(name() + end))) count += 1;
  for (const end of [...sides, ''])
    if (existsSync(path + end)) renameSync(path + end, name() + end);
};

const allAside = (path: string): string[] => {
  const files = readdirSync(dirname(path)).filter((file) => file.startsWith(basename(path) + mark));
  const names = files.map((file) => file.replace(/-(?:wal|shm)$/u, ''));
  return [...new Set(names)].toSorted().map((name) => join(dirname(path), name));
};

export interface Opened {
  file: LogFile;
  // All the damaged files that were ever put aside and are still there.
  aside: string[];
}

// `say` tells the operator: a start that takes minutes must not look as if it hung.
export const mend = (path: string, say: (sentence: string) => void): Opened => {
  // Only once it is whole does it take the place of the other. A kill may have come between.
  const fresh = `${path}.new`;
  if (!existsSync(path) && existsSync(fresh)) renameSync(fresh, path);
  try {
    return { file: logFile(path), aside: allAside(path) };
  } catch (error) {
    if (!(error instanceof DamagedFileError)) throw error;
  }
  say(
    `the log ${path} is damaged. What can still be read of it is being saved, which may take some minutes.`,
  );
  removeAll(fresh);
  try {
    makeFresh(path, fresh);
  } catch (error) {
    removeAll(fresh);
    throw error;
  }
  putAside(path);
  renameSync(fresh, path);
  return { file: logFile(path), aside: allAside(path) };
};
