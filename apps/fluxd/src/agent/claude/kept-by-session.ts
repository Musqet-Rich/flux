import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { deadLink } from './dead-link.ts';
import { isMissing } from '../is-missing.ts';

// A link is followed, as in the projects: what is deleted has the id in its name. One that leads
// nowhere, as to a disk that is not there now, says nothing about what it held.
const isThere = async (path: string, session: string): Promise<boolean> => {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (!isMissing(error)) throw error;
    const link = await deadLink(path);
    if (link !== undefined) throw new HistoryUnreadableError(session, link);
    return false;
  }
};

// Those that have a folder for each session, by its id (code.claude.com/docs/en/claude-directory).
const folders = ['file-history', 'session-env', 'tasks', 'image-cache', 'uploads', 'dev-mods'];

// What Claude keeps of a session outside its projects: earlier copies of the files it edited, what it
// set for its shells, its lists of tasks, files that came with messages, and its debug log. Only what
// has the id in its name. `session` has to be a uuid. Rejects if one of these folders is a link that
// leads nowhere.
export const keptBySession = async (
  folder: string,
  session: string,
): Promise<readonly string[]> => {
  const inFolder = async (
    name: string,
    find: (path: string) => readonly string[] | Promise<readonly string[]>,
  ): Promise<readonly string[]> => {
    const path = join(folder, name);
    if (!(await isThere(path, session))) return [];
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
