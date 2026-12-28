import { createReadStream } from 'node:fs';
import { readdir, stat, utimes } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import type { AgentHistory, HistoryPlace } from '../agent.ts';
import { parseJson } from './parse-json.ts';
import { record } from './record.ts';
import { undocumented } from './undocumented.ts';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

// Only a folder that is not there is empty. One that cannot be read must not pass for "no
// history": the messages in it would be given a second time.
const noneIfMissing = (error: unknown): [] => {
  if (record(error)['code'] === 'ENOENT') return [];
  throw error;
};

const isFile = async (path: string): Promise<boolean> => {
  const found = await stat(path).catch(() => null);
  return found !== null && found.isFile();
};

const sideFiles = async (path: string): Promise<readonly string[]> => {
  const folder = path.slice(0, -'.jsonl'.length);
  const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch(
    noneIfMissing,
  );
  return found.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
};

const readIds = async (path: string): Promise<readonly string[]> => {
  const ids: string[] = [];
  // Line by line, as a history can be very large. A killed process may leave half a last line,
  // which is not JSON and so is not counted.
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of lines) ids.push(...undocumented.readIn(parseJson(line)));
  return ids;
};

// The file stays in the folder of the place the session began in, so every project folder is
// looked in.
const filesOf = async ({
  session,
  accountFolder = join(homedir(), '.claude'),
}: HistoryPlace): Promise<readonly string[]> => {
  if (!uuid.test(session)) return [];
  const projects = join(accountFolder, 'projects');
  const names = await readdir(projects).catch(noneIfMissing);
  const paths = names.map((name) => join(projects, name, `${session}.jsonl`));
  const there = await Promise.all(paths.map((path) => isFile(path)));
  return paths.filter((_, at) => there[at] === true);
};

export const claudeHistory = {
  // True only once the process is gone: a message reaches the file about a tenth of a second
  // after it was handed over.
  read: async (place: HistoryPlace): Promise<AgentHistory | undefined> => {
    const files = await filesOf(place);
    if (files.length === 0) return undefined;
    const ids = await Promise.all(files.map((path) => readIds(path)));
    return { read: new Set(ids.flat()) };
  },

  // Claude deletes by the date of each file, those of subagents and large results in the side
  // folder included. The dates of folders do not count. Nothing inside a file is changed.
  renew: async (place: HistoryPlace): Promise<void> => {
    const now = new Date();
    const files = await filesOf(place);
    const beside = await Promise.all(files.map((path) => sideFiles(path)));
    // One that went away meanwhile needs no new date.
    await Promise.allSettled([...files, ...beside.flat()].map((path) => utimes(path, now, now)));
  },
};
