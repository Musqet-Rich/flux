import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DamagedFileError } from './damaged-file-error.ts';
import { explaining } from './explaining.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';
import { saveReadable } from './save-readable.ts';

// Opens the log also if the disk has damaged its file. What can still be read of it goes into a new
// file, the other boxes have the rest, and the damaged one is put aside and never deleted.

const sides = ['-wal', '-shm'];

const removeAll = (path: string): void => {
  for (const end of ['', ...sides]) rmSync(path + end, { force: true });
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
    explaining.mustBeDamage(error);
    return undefined;
  }
};

// What the log is opened for. It reads more than the check of the file does, which does not see every
// damage.
export type Use<T> = (file: LogFile) => T;

const openAndUse = <T>(path: string, use: Use<T>): { file: LogFile; used: T } => {
  const file = logFile(path);
  try {
    return { file, used: explaining.run(path, () => use(file)) };
  } catch (error) {
    file.db.close();
    throw error;
  }
};

const makeFresh = (path: string, fresh: string, use: Use<unknown>): void => {
  const file = logFile(fresh);
  const old = openToRead(path);
  try {
    if (old !== undefined) {
      file.inOneStep(() => {
        saveReadable(old, path, file);
      });
    }
    // If the new one is no better, the damaged one keeps its place, and is not put aside again at
    // every start.
    explaining.run(fresh, () => use(file));
    // Closing would say nothing if there is no room to move it there, and only the file itself is
    // to be renamed.
    file.wipe();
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
  return files.toSorted().map((file) => join(dirname(path), file));
};

export interface Opened<T> {
  file: LogFile;
  // What `use` gave.
  used: T;
  // All the damaged files that were ever put aside and are still there, with their side files.
  aside: string[];
}

// `say` tells the operator: a start that takes minutes must not look as if it hung. This mends once:
// if `use` meets damage in the new file too, it fails with that.
export const mend = <T>(path: string, say: (sentence: string) => void, use: Use<T>): Opened<T> => {
  // Only once it is whole does it take the place of the other. A kill may have come between.
  const fresh = `${path}.new`;
  if (!existsSync(path) && existsSync(fresh)) renameSync(fresh, path);
  try {
    return { ...openAndUse(path, use), aside: allAside(path) };
  } catch (error) {
    if (!(error instanceof DamagedFileError)) throw error;
  }
  say(
    `the log ${path} is damaged. What can still be read of it is being saved, which may take some minutes.`,
  );
  removeAll(fresh);
  try {
    makeFresh(path, fresh, use);
  } catch (error) {
    removeAll(fresh);
    throw error;
  }
  putAside(path);
  renameSync(fresh, path);
  return { ...openAndUse(path, use), aside: allAside(path) };
};
