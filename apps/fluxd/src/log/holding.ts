import { ids, limits } from '@flux/protocol';

import type { Place } from './about.ts';
import { damage } from './damage.ts';
import { DamagedEntryError } from './damaged-entry-error.ts';
import type { LogFile } from './log-file.ts';
import type { Shown } from './shown.ts';
import { shown } from './shown.ts';
import { stored } from './stored.ts';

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
  // What follows a number in a log that an app may see, up to another number if one is given.
  shown: (log: string, seq: number, upTo?: number) => Shown[];
  // The first damaged entry of each log. Those after it come when it is good again or given up.
  // Any read may find one. `watchDamage` then has the others asked for a good copy, and
  // whoever puts the box together has to call it. Without that, they are asked when the next message
  // comes.
  damaged: () => Place[];
  // For one of these that no other box has a good copy of. It becomes a hole, or no other box would
  // ever get what follows it, and `odd` counts it as lost.
  giveUp: (place: Place) => void;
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

const logPage = (file: LogFile, log: string, after: number): string[] => {
  const page: string[] = [];
  let size = 0;
  const rows = file.sql(
    'SELECT log, seq, text FROM entries WHERE log = ? AND seq > ? ORDER BY seq',
  );
  for (const row of rows.iterate(log, after)) {
    const value = stored.read(row);
    if (value === undefined) {
      const seq = Number(row['seq']);
      if (damage(file).isAt({ log, seq })) break;
      throw new DamagedEntryError(log, seq);
    }
    // None is larger than a page.
    size += Buffer.byteLength(value.text);
    if (size > limits.entry) break;
    page.push(value.text);
  }
  return page;
};

const giveUp = (file: LogFile, place: Place): void => {
  file.inOneStep(() => {
    if (!damage(file).isAt(place)) return;
    damage(file).dig(place);
    damage(file).lose(place);
  });
  file.wipe();
};

export const holding = (file: LogFile): Holding => ({
  last: (log) => lastOf(file, log),
  whole: (log) => wholeUpTo(file, log),
  held: () => heldIn(file),
  after: (log, seq) => logPage(file, log, seq),
  shown: (log, seq, upTo = Number.MAX_SAFE_INTEGER) => shown(file, log, seq, upTo),
  // Of a log whose name is damaged, nobody can be asked.
  damaged: () =>
    damage(file)
      .all()
      .filter(({ log }) => ids.isLog(log)),
  giveUp: (place) => {
    giveUp(file, place);
  },
});
