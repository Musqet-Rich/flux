import { statfsSync } from 'node:fs';

import { DiskFullError } from './log/disk-full-error.ts';

// Left free for the log, and for deleting, which needs room too (1-log, 2.1).
const leftFree = 256 * 1_048_576;

// For what is kept beside the log: throws a `DiskFullError` if the disk of this folder has too little
// left to add so many bytes.
export const mustHaveRoom = (folder: string, bytes = 0): void => {
  const { bavail, bsize } = statfsSync(folder);
  if (bavail * bsize - bytes < leftFree) throw new DiskFullError('too little room is left');
};
