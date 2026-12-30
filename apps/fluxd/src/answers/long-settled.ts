import type { SessionRow } from '@flux/protocol';

// For so long a session that was settled by hand stays in the list (1-log, 3.3).
const settledFor = 30 * 24 * 60 * 60 * 1000;

// The row as an app is given it: it says so if the list leaves its session out. One in which
// something happened since, or waits, is in the list however long ago it was settled, and so is one that
// was deleted and can still be brought back.
export const longSettled = (row: SessionRow, now: number): SessionRow => {
  const { place, active, queued, deleted } = row;
  const since = now - settledFor;
  const isOld = place?.place === 'settled' && (place.at ?? Infinity) < since && active < since;
  return isOld && queued === 0 && typeof deleted !== 'number' ? { ...row, unlisted: true } : row;
};
