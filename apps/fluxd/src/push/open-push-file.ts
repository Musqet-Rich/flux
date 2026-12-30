import { chmodSync, closeSync, openSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// A step may only add to these, as in the other files (2-messages-versions, 3.4).
const tables = `
  CREATE TABLE IF NOT EXISTS noticed (
    session TEXT PRIMARY KEY, since INTEGER NOT NULL, due INTEGER, reason TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS sends (
    session TEXT NOT NULL, app TEXT NOT NULL, since INTEGER NOT NULL, tries INTEGER NOT NULL,
    due INTEGER NOT NULL, unreached INTEGER, PRIMARY KEY (session, app)) STRICT;
  CREATE TABLE IF NOT EXISTS removed (id TEXT PRIMARY KEY) STRICT;`;

// It survives a kill of fluxd without waiting for the drive at each write. A power cut may take the
// last moments.
const settings = 'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL';

const openAt = (path: string): DatabaseSync => {
  closeSync(openSync(path, 'a', 0o600));
  chmodSync(path, 0o600);
  const db = new DatabaseSync(path);
  try {
    db.exec(`${settings}; ${tables}`);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};

const inMemory = (): DatabaseSync => {
  const db = new DatabaseSync(':memory:');
  db.exec(tables);
  return db;
};

// Whatever is wrong with the file, fluxd starts.
export const openPushFile = (path: string): DatabaseSync => {
  try {
    return openAt(path);
  } catch {
    try {
      for (const side of ['', '-wal', '-shm']) rmSync(`${path}${side}`, { force: true });
      return openAt(path);
    } catch {
      return inMemory();
    }
  }
};
