import { existsSync, realpathSync } from 'node:fs';

// A folder by its real path, if it is there.
export const realFolder = (folder: string): string =>
  existsSync(folder) ? realpathSync.native(folder) : folder;
