import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { onTestFinished } from 'vitest';

// From now on the system says of these folders, by their real paths, and of all in them that they are on another
// disk. Nothing is mounted for it. Until the test ends.
export const mountedAt = (...mounts: readonly string[]): void => {
  const { lstatSync } = fs;
  const isOn = (path: string): boolean =>
    mounts.some((mount) => path === mount || path.startsWith(`${mount}/`));
  Object.assign(fs, {
    lstatSync: (path: fs.PathLike, options?: fs.StatOptions & { throwIfNoEntry?: boolean }) => {
      const found = lstatSync(path, options);
      if (found !== undefined && isOn(String(path))) {
        const { dev } = found;
        Object.assign(found, { dev: typeof dev === 'bigint' ? dev + 1n : dev + 1 });
      }
      return found;
    },
  });
  syncBuiltinESMExports();
  onTestFinished(() => {
    Object.assign(fs, { lstatSync });
    syncBuiltinESMExports();
  });
};
