import { entry, ids, limits } from '@flux/protocol';

import type { Place } from './about.ts';
import { damage } from './damage.ts';
import { DiskFullError } from './disk-full-error.ts';
import type { LogFile } from './log-file.ts';
import type { Shown } from './shown.ts';
import { shown } from './shown.ts';

// What this box has of each log, and reading it for another box.
export interface Holding {
  // The highest number held in a log, 0 if none. Everything below it is held too.
  last: (log: string) => number;
  // The highest number up to which nothing is damaged. For copying this is what the box has: it
  // passes on no more, as no box would take what is damaged nor what follows, and asks for the rest.
  whole: (log: string) => number;
  // `whole` of every log this box knows.
  held: () => Record<string, number>;
  // What follows a number in a log, oldest first and holes too: up to 256 KB, and none that is
  // damaged. Nothing if there is no more to give.
  after: (log: string, seq: number) => string[];
  // What follows a number in a log that an app may see.
  shown: (log: string, seq: number) => Shown[];
}

const lastOf = ({ sql }: LogFile, log: string): number =>
  Number(sql('SELECT max(seq) AS last FROM entries WHERE log = ?').get(log)?.['last'] ?? 0);

const wholeUpTo = (file: LogFile, log: string): number => {
  const damaged = damage(file).first(log);
  return damaged === undefined ? lastOf(file, log) : damaged - 1;
};

const heldIn = (file: LogFile): Record<string, number> => {
  const next = file.sql('SELECT min(log) AS log FROM entries WHERE log > ?');
  const held: [string, number][] = [];
  for (let log = next.get('')?.['log']; typeof log === 'string'; log = next.get(log)?.['log']) {
    // The name may be damaged too, and then no other box would read any of this.
    if (ids.isLog(log)) held.push([log, wholeUpTo(file, log)]);
  }
  return Object.fromEntries(held);
};

// Reading works on a full disk too (1-log, 3.5). The damage is then noticed again later.
const note = (file: LogFile, place: Place): void => {
  try {
    file.inOneStep(() => {
      damage(file).mark(place);
    });
  } catch (error) {
    if (!(error instanceof DiskFullError)) throw error;
  }
};

const logPage = (file: LogFile, log: string, after: number): string[] => {
  const page: string[] = [];
  let size = 0;
  const rows = file.sql('SELECT seq, text FROM entries WHERE log = ? AND seq > ? ORDER BY seq');
  for (const row of rows.iterate(log, after)) {
    const reading = entry.read(row['text']);
    const seq = Number(row['seq']);
    if (!reading.ok || reading.value.log !== log || reading.value.seq !== seq) {
      note(file, { log, seq });
      break;
    }
    // None is larger than a page.
    size += Buffer.byteLength(reading.value.text);
    if (size > limits.entry) break;
    page.push(reading.value.text);
  }
  return page;
};

export const holding = (file: LogFile): Holding => ({
  last: (log) => lastOf(file, log),
  whole: (log) => wholeUpTo(file, log),
  held: () => heldIn(file),
  after: (log, seq) => logPage(file, log, seq),
  shown: (log, seq) => shown(file, log, seq),
});
