import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { onTestFinished } from 'vitest';

const real = fs.statfsSync;

const put = (statfs: unknown): void => {
  Object.assign(fs, { statfsSync: statfs });
  syncBuiltinESMExports();
};

// Every disk says that it has so many bytes left for this user, until the test is over. The rest of
// what is free is for root only. Gives what ends it sooner.
export const freeRoom = (bytes: number): (() => void) => {
  put(() => ({ bsize: 4096, bavail: bytes / 4096, bfree: Number.MAX_SAFE_INTEGER }));
  const end = (): void => {
    put(real);
  };
  onTestFinished(end);
  return end;
};
