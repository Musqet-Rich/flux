import { entry } from '@flux/protocol';

import type { Place } from './about.ts';
import type { LogFile } from './log-file.ts';

// Entries that the disk has damaged, as far as they were noticed. All that are damaged are when one
// of them is read. Another box can have a good copy.
export interface Damage {
  mark: (place: Place) => void;
  // Something good stands there now.
  clear: (place: Place) => void;
  // The first damaged one of a log.
  first: (log: string) => number | undefined;
  isAt: (place: Place) => boolean;
  // The first of each log.
  all: () => Place[];
  // Makes a hole of any entry.
  dig: (place: Place) => void;
  // Nobody has a good copy. It is counted for ever.
  lose: (place: Place) => void;
}

const clear = ({ sql }: LogFile, { log, seq }: Place): void => {
  sql('DELETE FROM d_damaged WHERE log = ? AND seq = ?').run(log, seq);
};

export const damage = (file: LogFile): Damage => {
  const { sql } = file;
  return {
    mark: ({ log, seq }) => {
      sql('INSERT OR IGNORE INTO d_damaged VALUES (?, ?)').run(log, seq);
    },
    clear: (place) => {
      clear(file, place);
    },
    dig: ({ log, seq }) => {
      sql('UPDATE entries SET text = ? WHERE log = ? AND seq = ?').run(
        entry.writeHole(log, seq),
        log,
        seq,
      );
      clear(file, { log, seq });
    },
    first: (log) => {
      const seq = sql('SELECT min(seq) AS seq FROM d_damaged WHERE log = ?').get(log)?.['seq'];
      return typeof seq === 'number' ? seq : undefined;
    },
    isAt: ({ log, seq }) =>
      sql('SELECT 1 FROM d_damaged WHERE log = ? AND seq = ?').get(log, seq) !== undefined,
    all: () =>
      sql('SELECT log, min(seq) AS seq FROM d_damaged GROUP BY log')
        .all()
        .map((row) => ({ log: String(row['log']), seq: Number(row['seq']) })),
    lose: ({ log, seq }) => {
      sql('INSERT OR IGNORE INTO lost VALUES (?, ?)').run(log, seq);
    },
  };
};
