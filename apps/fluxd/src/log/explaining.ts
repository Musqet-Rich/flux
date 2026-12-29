import { rmSync, writeFileSync } from 'node:fs';

import { DamagedFileError } from './damaged-file-error.ts';
import { DiskFullError } from './disk-full-error.ts';

// Says what SQLite's errors mean, where it does not say so itself.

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
// SQLITE_IOERR. It may pass, as when a drive went away.
const unread = 10;
const perhapsFull = new Set([unread, 14]);
// SQLITE_CORRUPT and SQLITE_NOTADB.
const damaged = new Set([11, 26]);

// As Node says it of a number that is too large for it. Flux never wrote one.
const isWildNumber = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ERR_OUT_OF_RANGE';

const explain = (error: unknown, path: string, write: typeof writeSome): unknown => {
  const code = codeOf(error);
  if (damaged.has(code) || isWildNumber(error)) return new DamagedFileError(error);
  return code === full || saysNoRoom(error) || (perhapsFull.has(code) && hasNoRoom(path, write))
    ? new DiskFullError(error)
    : error;
};

// `write` is what tells whether the disk is full, for tests.
const run = <T>(path: string, step: () => T, write = writeSome): T => {
  try {
    return step();
  } catch (error) {
    throw explain(error, path, write);
  }
};

const isUnread = (error: unknown): boolean => codeOf(error) === unread;

// SQLITE_ERROR: a table is not there. In a file of ours that is damage.
const lacksTable = 1;

// For whoever goes on without what is damaged. Everything else may pass, such as a drive that went
// away, a lock or a lack of memory, and then the file must stay in its place.
const mustBeDamage = (error: unknown): void => {
  const code = codeOf(error);
  if (damaged.has(code) || code === lacksTable || isWildNumber(error)) return;
  throw error;
};

export const explaining = { codeOf, isUnread, mustBeDamage, writeSome, run };
