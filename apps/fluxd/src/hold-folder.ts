import { closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { errorCode } from './error-code.ts';
import { StartError } from './start-error.ts';

// Node has no file locks of its own, and SQLite does. The system lets go of one when the process
// ends, however it ends, so nothing is left behind to clear up. The file itself stays empty.

// One that is no longer reachable would be closed, and the lock with it.
const held = new Set<DatabaseSync>();

// Only if it is not there. Opening and closing it would end a lock that this process has on it.
const makeFile = (path: string): void => {
  try {
    closeSync(openSync(path, 'wx', 0o600));
  } catch (error) {
    if (errorCode(error) !== 'EEXIST') throw error;
  }
};

const lock = (path: string): DatabaseSync => {
  makeFile(path);
  const db = new DatabaseSync(path);
  try {
    // In memory, as a file beside it would stay after a kill, and needs room on some full disks.
    db.exec('PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE');
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
};

const busy = 5;

// Keeps every other fluxd out of the folder until the function it gives is called.
export const holdFolder = (folder: string): (() => void) => {
  try {
    const db = lock(join(folder, 'fluxd.lock'));
    held.add(db);
    return () => {
      if (held.delete(db)) db.close();
    };
  } catch (error) {
    const sqlite = error instanceof Error && 'errcode' in error ? error.errcode : undefined;
    const why = sqlite === undefined ? errorCode(error) : `SQLite error ${JSON.stringify(sqlite)}`;
    throw new StartError(
      sqlite === busy
        ? `another fluxd is running on ${folder}. Stop it first, or set FLUXD_DATA to another folder.`
        : `the data folder ${folder} cannot be locked: ${why ?? 'unknown error'}`,
    );
  }
};
