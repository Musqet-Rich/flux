import type { SessionRow } from '@flux/protocol';

const hour = 60 * 60 * 1000;
const day = 24 * hour;
// After that a box erases them (1-log, 3.7).
const keptFor = 7 * day;

export interface DeletedSession {
  row: SessionRow;
  // For how long it can still be brought back.
  left: string;
}

const count = (much: number, one: string): string => `${much} ${one}${much === 1 ? '' : 's'}`;

const leftText = (left: number): string => {
  if (left >= day) return count(Math.floor(left / day), 'day');
  return left >= hour ? count(Math.floor(left / hour), 'hour') : 'Less than an hour';
};

// Those that can be brought back, the last one first. `now` is by the clock of the box.
export const deletedSessions = (
  sessions: readonly SessionRow[],
  now: number,
): readonly DeletedSession[] =>
  sessions
    .flatMap((row) => {
      const left = (row.deleted ?? -Infinity) + keptFor - now;
      return left > 0 ? [{ row, left }] : [];
    })
    .toSorted((a, b) => b.left - a.left)
    .map(({ row, left }) => ({ row, left: `${leftText(left)} left` }));
