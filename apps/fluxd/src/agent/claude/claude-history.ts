import { createReadStream } from 'node:fs';
import { readdir, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import type { AgentHistory, HistoryPlace } from '../agent.ts';
import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { claudeFolder } from './claude-folder.ts';
import { isMissing } from './is-missing.ts';
import { lineSplitter } from './line-splitter.ts';
import { parseJson } from './parse-json.ts';
import { undocumented } from './undocumented.ts';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

const noneIfMissing = (error: unknown): [] => {
  if (isMissing(error)) return [];
  throw error;
};

// Whatever else is wrong with it must not pass for "no history": the messages in it would be
// given a second time.
const isThere = async (path: string, session: string): Promise<boolean> => {
  try {
    if ((await stat(path)).isFile()) return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
  throw new HistoryUnreadableError(session);
};

const sideFiles = async (path: string): Promise<readonly string[]> => {
  const folder = path.slice(0, -'.jsonl'.length);
  const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch(
    noneIfMissing,
  );
  return found.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
};

// Line by line, as a history can be very large, and cut at nothing but the end of a line: a
// message can have characters in it that also count as one elsewhere, such as U+2028.
const readFile = async (path: string, longestLine: number): Promise<AgentHistory> => {
  const read = new Set<string>();
  let doubtful = false;
  const take = (line: string): boolean => {
    const row = parseJson(line);
    for (const id of undocumented.readIn(row)) read.add(id);
    return row !== undefined;
  };
  const lines = lineSplitter(
    longestLine,
    (line) => {
      if (!take(line)) doubtful = true;
    },
    () => {
      doubtful = true;
    },
  );
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) lines.push(String(chunk));
  // A killed process may leave half a last line. Claude cannot read that one either.
  take(lines.rest());
  return { read, doubtful };
};

// The file stays in the folder of the place the session began in, so every project folder is
// looked in.
const filesOf = async ({ session, ...place }: HistoryPlace): Promise<readonly string[]> => {
  if (!uuid.test(session)) return [];
  const projects = join(claudeFolder(place), 'projects');
  const names = await readdir(projects).catch(noneIfMissing);
  const paths = names.map((name) => join(projects, name, `${session}.jsonl`));
  const there = await Promise.all(paths.map((path) => isThere(path, session)));
  return paths.filter((_, at) => there[at] === true);
};

export const claudeHistory = {
  // True only once the process is gone: a message reaches the file about a tenth of a second
  // after it was handed over.
  read: async (
    place: HistoryPlace,
    longestLine = 256 * 1024 * 1024,
  ): Promise<AgentHistory | undefined> => {
    const files = await filesOf(place);
    if (files.length === 0) return undefined;
    const all = await Promise.all(files.map((path) => readFile(path, longestLine)));
    return {
      read: new Set(all.flatMap(({ read }) => [...read])),
      doubtful: all.some(({ doubtful }) => doubtful),
    };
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
