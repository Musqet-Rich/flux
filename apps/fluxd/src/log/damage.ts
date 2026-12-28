import type { Place } from './about.ts';
import type { LogFile } from './log-file.ts';

// Entries that the disk has damaged, as far as they were noticed: at the last rebuild, or when they
// were to be sent. Another box can have a good copy.
export interface Damage {
  mark: (place: Place) => void;
  // Something good stands there now.
  clear: (place: Place) => void;
  // The first damaged one of a log.
  first: (log: string) => number | undefined;
  isAt: (place: Place) => boolean;
}

export const damage = ({ sql }: LogFile): Damage => ({
  mark: ({ log, seq }) => {
    sql('INSERT OR IGNORE INTO d_damaged VALUES (?, ?)').run(log, seq);
  },
  clear: ({ log, seq }) => {
    sql('DELETE FROM d_damaged WHERE log = ? AND seq = ?').run(log, seq);
  },
  first: (log) => {
    const seq = sql('SELECT min(seq) AS seq FROM d_damaged WHERE log = ?').get(log)?.['seq'];
    return typeof seq === 'number' ? seq : undefined;
  },
  isAt: ({ log, seq }) =>
    sql('SELECT 1 FROM d_damaged WHERE log = ? AND seq = ?').get(log, seq) !== undefined,
});
