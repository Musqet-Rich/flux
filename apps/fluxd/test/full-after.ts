import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { onTestFinished } from 'vitest';

const real = fs.writeSync;

const put = (write: unknown): void => {
  Object.assign(fs, { writeSync: write });
  syncBuiltinESMExports();
};

// Every disk takes so many bytes more, and then says this, until what it gives back is called.
export const fullAfter = (bytes: number, code: string): (() => void) => {
  let left = bytes;
  put((open: number, data: Buffer, from: number, length: number, at: number): number => {
    if (left === 0) throw Object.assign(new Error('made up'), { code });
    const done = real(open, data, from, Math.min(length, left), at);
    left -= done;
    return done;
  });
  const works = (): void => {
    put(real);
  };
  onTestFinished(works);
  return works;
};
