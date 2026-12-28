import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

// The folder for what Claude is started with, inside fluxd's own data folder and open to this
// user only. A file in it can hold a proxy's password, and a fluxd that was killed leaves its
// last ones behind. So this is to be called at fluxd's start, before any session starts: it
// empties the folder. The data folder has to be there.
export const privateFolder = async (dataFolder: string): Promise<string> => {
  const folder = join(dataFolder, 'starting');
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { mode: 0o700 });
  return folder;
};
