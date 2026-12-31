import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { errorCode } from '../error-code.ts';
import { syncFolder } from '../sync-folder.ts';

// For this user only, unless it is there. It is not looked for first, as another installation can make it
// in between.
export const makeFolder = (folder: string): void => {
  try {
    mkdirSync(folder, { mode: 0o700 });
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return;
    throw error;
  }
  syncFolder(dirname(folder));
};
