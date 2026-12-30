import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { onTestFinished } from 'vitest';

const real = fs.statfsSync;

const put = (statfs: unknown): void => {
  Object.assign(fs, { statfsSync: statfs });
  syncBuiltinESMExports();
};

// Every disk says that it has so many bytes left for this user, until the test is over. The rest of
// what is free is for root only. Given as a function, it is asked each time. Gives what ends it sooner.
export const freeRoom = (bytes: number | (() => number)): (() => void) => {
  const left = typeof bytes === 'number' ? (): number => bytes : bytes;
  put(() => ({ bsize: 4096, bavail: left() / 4096, bfree: Number.MAX_SAFE_INTEGER }));
  const end = (): void => {
    put(real);
  };
  onTestFinished(end);
  return end;
};
