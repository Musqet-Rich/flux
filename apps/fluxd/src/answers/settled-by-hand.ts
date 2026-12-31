import type { SessionRow } from '@flux/protocol';

// Since when a session is settled by hand, if nothing has happened since that brings it back
// (4-session-life, 2.3).
export const settledByHand = ({
  place,
  state,
}: Pick<SessionRow, 'place' | 'state'>): number | undefined => {
  if (place?.place !== 'settled') return undefined;
  const at = place.at ?? undefined;
  if (at === undefined || (state?.run === 'needs_you' && (state.since ?? 0) > at)) return undefined;
  return (place.turn ?? undefined) === (state?.turn?.id ?? undefined) ? at : undefined;
};
