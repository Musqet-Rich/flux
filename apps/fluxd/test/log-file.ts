import { join } from 'node:path';

import { entriesIn } from './entries-in.ts';

const entries = (folder: string): ReturnType<typeof entriesIn> => entriesIn(join(folder, 'log.db'));

// What the logs in this data folder hold.
export const logFile = {
  entries,
  // Of each log, the kinds of what is in it, the oldest log first.
  kinds: (folder: string): string[][] =>
    Object.values(Object.groupBy(entries(folder), ({ log }) => log)).map((all = []) =>
      all.toSorted((a, b) => a.seq - b.seq).map(({ kind }) => kind),
    ),
};
