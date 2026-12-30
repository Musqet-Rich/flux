import type { SessionState } from '@flux/protocol';

export interface Resting {
  readonly state: SessionState | undefined;
  // Of the messages that wait for it or are held.
  readonly queued: number;
  // When something last changed in it.
  readonly changed: number;
  // The open sessions that report to it.
  readonly members: readonly Resting[];
}

// Since when a session is at rest: it does nothing, waits for nothing that comes by itself, and nor does
// any below it (6-director, 3.3). Nothing if it is not.
export const restSince = ({ state, queued, changed, members }: Resting): number | undefined => {
  if (!state || queued > 0 || state.doing !== 'none') return undefined;
  if (state.run !== 'finished' && state.run !== 'needs_you') return undefined;
  if ((state.background ?? []).length > 0) return undefined;
  if ((state.pullRequests ?? []).some(({ waits }) => waits)) return undefined;
  const below = members.map((one) => restSince(one));
  if (below.includes(undefined)) return undefined;
  return Math.max(changed, ...below.flatMap((since) => since ?? []));
};
