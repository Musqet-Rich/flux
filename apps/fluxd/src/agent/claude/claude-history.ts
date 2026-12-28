import { createReadStream } from 'node:fs';
import { utimes } from 'node:fs/promises';

import type { AgentHistory, HistoryPlace } from '../agent.ts';
import { historyFiles } from './history-files.ts';
import { lineSplitter } from './line-splitter.ts';
import { parseJson } from './parse-json.ts';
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
};
