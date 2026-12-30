import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from './is-missing.ts';
import { LinkedFolderError } from './linked-folder-error.ts';

// Behind a link is a place that may be somebody else's: nothing is deleted there.
const isOwnFolder = async (path: string): Promise<boolean> => {
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new LinkedFolderError(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
};

// Those that have a folder for each session, by its id (code.claude.com/docs/en/claude-directory).
const folders = ['file-history', 'session-env', 'tasks', 'image-cache', 'uploads', 'dev-mods'];

// What Claude keeps of a session outside its projects: earlier copies of the files it edited, what it
// set for its shells, its lists of tasks, files that came with messages, and its debug log. Only what
// has the id in its name. `session` has to be a uuid. Rejects if one of these folders is a link.
export const keptBySession = async (
  folder: string,
  session: string,
): Promise<readonly string[]> => {
  const inFolder = async (
    name: string,
    find: (path: string) => readonly string[] | Promise<readonly string[]>,
  ): Promise<readonly string[]> => {
    const path = join(folder, name);
    if (!(await isOwnFolder(path))) return [];
    return (await find(path)).map((one) => join(path, one));
  };
  const isList = (name: string): boolean =>
    name.startsWith(`${session}-agent-`) && name.endsWith('.json');
  const found = await Promise.all([
    ...folders.map((name) => inFolder(name, () => [session])),
    inFolder('todos', async (path) => (await readdir(path)).filter((name) => isList(name))),
    inFolder('debug', () => [`${session}.txt`]),
  ]);
  return found.flat();
};
