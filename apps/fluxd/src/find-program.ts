import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const canRun = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// Where this program is, by the PATH. A place in it that depends on the folder one is in is passed
// over, as an agent runs in folders whose files other people wrote. A link is not followed, as an
// update may make it point to something else.
export const findProgram = (name: string, path = ''): string | undefined =>
  path
    .split(delimiter)
    .filter((folder) => isAbsolute(folder))
    .map((folder) => join(folder, name))
    .find((file) => canRun(file));
