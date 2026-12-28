import { closeSync, fsyncSync, openSync } from 'node:fs';

// Waits until the drive has the names in a folder, as `fsync` of a file does for its content.
export const syncFolder = (folder: string): void => {
  const open = openSync(folder, 'r');
  try {
    fsyncSync(open);
  } finally {
    closeSync(open);
  }
};
