import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from './error-code.ts';
import { StartError } from './start-error.ts';
import { syncFolder } from './sync-folder.ts';

const length = 32;

const read = (path: string): Uint8Array | undefined => {
  try {
    const key = readFileSync(path);
    return key.length === length ? key : undefined;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
};

const make = (folder: string, path: string): Uint8Array => {
  const key = randomBytes(length);
  // Whole or not there, also if this is cut off.
  const file = openSync(`${path}.new`, 'w', 0o600);
  try {
    writeFileSync(file, key);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(`${path}.new`, path);
  syncFolder(folder);
  return key;
};

// The secret with which this box tells one server's address from another without showing it to
// the other boxes (5-accounts, 3.6). It never leaves the box. One that is lost or damaged is made
// anew: then the person is asked once more about each address that was agreed to.
export const addressKey = (folder: string): Uint8Array => {
  const path = join(folder, 'address-key');
  try {
    return read(path) ?? make(folder, path);
  } catch (error) {
    throw new StartError(`${path} cannot be used: ${errorCode(error) ?? 'unknown error'}`);
  }
};
