import type { InboxPlace, SessionRow } from '@flux/protocol';

import { placeHolds } from './place-holds.ts';
import { standing } from './standing.ts';

// The box adds when it was set. What does not apply is `null`, never left out.
const placeOf = (
  { state }: SessionRow,
  place: InboxPlace['place'],
  until: number | null = null,
): InboxPlace => ({ place, until, turn: state?.turn?.id ?? null });

// Settling one at work waits until its turn is over.
const isAtWork = (row: SessionRow, now: number): boolean =>
  ['working', 'waiting', 'moving'].includes(
    standing(row, { now, settleAfter: 'off', leads: new Set() }),
  );

// What to set to undo a change. `row`: as it is now, and `before`: its place until then. The box writes a
// new time with it, so being put away would begin again if it is over.
const placeBefore = (
  row: SessionRow,
  before: SessionRow['place'],
  now: number,
): InboxPlace | null => {
  const was = { ...row, place: before };
  const isOver = was.place?.place !== 'normal' && !placeHolds(was, now);
  return isOver ? null : (was.place ?? null);
};

export const placeChange = { placeOf, isAtWork, placeBefore } as const;
