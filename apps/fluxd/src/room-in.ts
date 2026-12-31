import { statfsSync } from 'node:fs';

// What this user can still write on the disk of this folder, in bytes.
export const roomIn = (folder: string): number => {
  const { bavail, bsize } = statfsSync(folder);
  return bavail * bsize;
};
