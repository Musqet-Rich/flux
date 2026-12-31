import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { onTestFinished } from 'vitest';

const real = fs.lstatSync;

const put = (lstatSync: unknown): void => {
  Object.assign(fs, { lstatSync });
  syncBuiltinESMExports();
};

// Until the test is over, whatever has a name like this looks as if it were on a disk of its own.
export const onOtherDisk = (name: string): void => {
  put((path: string) => {
    const found = real(path);
    return path.endsWith(name) ? Object.assign(found, { dev: -1 }) : found;
  });
  onTestFinished(() => {
    put(real);
  });
};
