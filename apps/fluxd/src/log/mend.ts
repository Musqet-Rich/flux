import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { DamagedFileError } from './damaged-file-error.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';

// Opens the log also if the disk has damaged its file. What can still be read of it goes into a new
// file, the other boxes have the rest, and the damaged one is put aside and never deleted.

const sides = ['-wal', '-shm'];

const removeAll = (path: string): void => {
  for (const end of ['', ...sides]) rmSync(path + end, { force: true });
};

interface Row {
  log: string;
  seq: number;
  text: string;
}

// Up to where the damage begins. In the order in which they came, so each log is unbroken up to
// some number.
const readRows = (db: DatabaseSync, from: string, take: (row: Row) => void): void => {
  const rows = db.prepare(from).iterate();
  const next = (): Record<string, unknown> | undefined => {
    try {
      const { done, value } = rows.next();
      return done === true ? undefined : value;
    } catch {
      return undefined;
    }
  };
  for (let row = next(); row !== undefined; row = next()) {
    const { log, seq, text } = row;
    if (typeof log === 'string' && typeof seq === 'number' && typeof text === 'string') {
      take({ log, seq, text });
    }
  }
};

const save = (db: DatabaseSync, { sql }: LogFile): void => {
  const last = new Map<string, number>();
  readRows(db, 'SELECT log, seq, text FROM entries ORDER BY rowid', ({ log, seq, text }) => {
    // The number may be damaged too, and everything below the last one counts as held.
    if (seq !== (last.get(log) ?? 0) + 1) return;
    sql('INSERT INTO entries (log, seq, text) VALUES (?, ?, ?)').run(log, seq, text);
    last.set(log, seq);
  });
  readRows(db, "SELECT log, seq, '' AS text FROM lost ORDER BY rowid", ({ log, seq }) => {
    sql('INSERT OR IGNORE INTO lost VALUES (?, ?)').run(log, seq);
  });
};

const openToRead = (path: string): DatabaseSync | undefined => {
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    // Throws if its list of tables is damaged.
    db.prepare(
      'SELECT (SELECT count(*) FROM entries WHERE 0), (SELECT count(*) FROM lost WHERE 0)',
    );
    return db;
  } catch {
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
    }
  } finally {
    old?.close();
    file.db.close();
  }
};

// Its side files first: a new file must never meet them.
const putAside = (path: string): string => {
  let count = 1;
  const name = (): string => `${path}.damaged-${count}`;
  while (['', ...sides].some((end) => existsSync(name() + end))) count += 1;
  for (const end of [...sides, ''])
    if (existsSync(path + end)) renameSync(path + end, name() + end);
  return name();
};

export interface Opened {
  file: LogFile;
  // Where the damaged file is, if it was put aside just now.
  aside: string | undefined;
}

// `say` tells the operator: a start that takes minutes must not look as if it hung.
export const mend = (path: string, say: (sentence: string) => void): Opened => {
  // Only once it is whole does it take the place of the other. A kill may have come between.
  const fresh = `${path}.new`;
  if (!existsSync(path) && existsSync(fresh)) renameSync(fresh, path);
  try {
    return { file: logFile(path), aside: undefined };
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
  const aside = putAside(path);
  renameSync(fresh, path);
  return { file: logFile(path), aside };
};
