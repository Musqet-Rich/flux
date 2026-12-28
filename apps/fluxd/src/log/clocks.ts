import type { LogFile } from './log-file.ts';

// How far the clock of each box is ahead of this one's, as of the last connection (1-log, 3.6).
// Only for times that another box wrote. Order and winners never look at a clock.
export interface Clocks {
  // `theirs` is the `clock` in the hello of that box.
  met: (box: string, theirs: number) => void;
  // A time that this box wrote, by our clock. From a box never met it is taken as written.
  toOurs: (box: string, time: number) => number;
}

export const clocks = (file: LogFile, box: string, now: () => number): Clocks => ({
  met: (other, theirs) => {
    if (other === box) return;
    file.inOneStep(() =>
      file
        .sql(
          `INSERT INTO clocks (box, ahead) VALUES (?, ?)
           ON CONFLICT (box) DO UPDATE SET ahead = excluded.ahead`,
        )
        .run(other, theirs - now()),
    );
  },
  toOurs: (other, time) => {
    const row = file.sql('SELECT ahead FROM clocks WHERE box = ?').get(other);
    return time - Number(row?.['ahead'] ?? 0);
  },
});
