import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { V2FolderError } from './v2-folder-error.ts';

// Where fluxd keeps everything it owns. Never V2's folder: both run on one box (ADR 0065).
// An empty FLUXD_DATA counts as unset; it would otherwise mean the current directory.
// This compares paths as written. A link to V2's folder is caught only by comparing real paths,
// which whatever creates the folder must do as well.
export const dataFolder = (env: NodeJS.ProcessEnv, home: string = homedir()): string => {
  const override = env['FLUXD_DATA'];
  if (override === undefined || override === '') return join(home, '.fluxd');
  const folder = resolve(override);
  if (folder === resolve(home, '.flux')) throw new V2FolderError(folder);
  return folder;
};
