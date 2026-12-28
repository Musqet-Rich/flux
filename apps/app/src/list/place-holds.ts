import type { SessionRow } from '@flux/protocol';

// One that comes to need someone after it was put away shows again. One that did already stays away.
const cameToNeedYou = ({ place, state }: SessionRow): boolean =>
  state?.run === 'needs_you' && (state.since ?? 0) > (place?.at ?? 0);

// Whether a session that was snoozed or settled by hand is still put away by that, once no turn
// runs (4-session-life, 2.3, rules 2 and 3). `now` is by the clock of the box.
export const placeHolds = (row: SessionRow, now: number): boolean => {
  const { place, state } = row;
  if (cameToNeedYou(row)) return false;
  if (place?.place === 'snoozed') return (place.until ?? 0) > now;
  return place?.place === 'settled' && (place.turn ?? undefined) === (state?.turn?.id ?? undefined);
};
