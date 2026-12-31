import { closeSync, fsyncSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Writes a file of a release for this user only, and waits until the drive has it. Never over one that is
// there.
export const writeNew = (folder: string, name: string, bytes: Uint8Array): void => {
  const file = openSync(join(folder, name), 'wx', 0o600);
  try {
    writeFileSync(file, bytes);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
};
