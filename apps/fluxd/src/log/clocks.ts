import type { LogFile } from './log-file.ts';

// How far the clock of each box is ahead of this one's, as of the last connection (1-log, 3.6).
// Only for times that another box wrote. Order and winners never look at a clock.
export interface Clocks {
  // `theirs` is the `clock` in the hello of that box. Says whether its times read differently now. A
  // difference of less than a second from before is only the way the hello took, and is left out.
  met: (box: string, theirs: number) => boolean;
  // A time that this box wrote, by our clock. From a box never met it is taken as written.
  toOurs: (box: string, time: number) => number;
}

const second = 1000;

const aheadOf = ({ sql }: LogFile, box: string): number =>
  Number(sql('SELECT ahead FROM clocks WHERE box = ?').get(box)?.['ahead'] ?? 0);

export const clocks = (file: LogFile, box: string, now: () => number): Clocks => ({
  met: (other, theirs) => {
    const ahead = theirs - now();
    if (other === box || Math.abs(ahead - aheadOf(file, other)) < second) return false;
    file.inOneStep(() =>
      file
        .sql(
          `INSERT INTO clocks (box, ahead) VALUES (?, ?)
           ON CONFLICT (box) DO UPDATE SET ahead = excluded.ahead`,
        )
        .run(other, ahead),
    );
    return true;
  },
  toOurs: (other, time) => time - aheadOf(file, other),
});
