import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { onTestFinished } from 'vitest';

const real = fs.renameSync;

const put = (renameSync: unknown): void => {
  Object.assign(fs, { renameSync });
  syncBuiltinESMExports();
};

// Until the test is over, or what this gives is called, a file of this name cannot be moved, as if it were
// locked.
export const failingRename = (name: string, code: string): (() => void) => {
  put((from: string, to: string) => {
    if (basename(from) === name) throw Object.assign(new TypeError(code), { code, path: from });
    real(from, to);
  });
  const end = (): void => {
    put(real);
  };
  onTestFinished(end);
  return end;
};
