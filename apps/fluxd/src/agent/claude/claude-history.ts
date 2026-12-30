import { createReadStream, rmSync } from 'node:fs';
import { utimes } from 'node:fs/promises';

import type { AgentHistory, HistoryPlace } from '../agent.ts';
import { historyFiles } from './history-files.ts';
import { lineSplitter } from '../line-splitter.ts';
import { parseJson } from '../parse-json.ts';
import { undocumented } from './undocumented.ts';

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

export const claudeHistory = {
  // True only once the process is gone: a message reaches the file about a tenth of a second
  // after it was handed over.
  read: async (
    place: HistoryPlace,
    longestLine = 256 * 1024 * 1024,
  ): Promise<AgentHistory | undefined> => {
    const files = await historyFiles.of(place);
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
    const files = await historyFiles.of(place);
    const beside = await Promise.all(files.map((path) => historyFiles.beside(path)));
    // One that went away meanwhile needs no new date.
    await Promise.allSettled([...files, ...beside.flat()].map((path) => utimes(path, now, now)));
  },

  // Deletes it, for good. Its process has to be gone. `mayGo` is asked once more when all is found, and
  // nothing else happens in fluxd between its answer and the end. The history itself goes last, so a
  // fluxd that is killed in between finds it again. Rejects if some of it cannot be looked at or
  // deleted. Needs no Claude on this box.
  erase: async (place: HistoryPlace, mayGo: () => boolean): Promise<void> => {
    const all = await historyFiles.all(place);
    if (!mayGo()) return;
    for (const path of all) rmSync(path, { recursive: true, force: true });
  },
};
