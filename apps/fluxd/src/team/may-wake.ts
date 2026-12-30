import type { SessionState } from '@flux/protocol';

export interface Stands {
  // The Director, or a Lead that is neither settled nor deleted.
  readonly leads: boolean;
  readonly state: Pick<SessionState, 'run' | 'why' | 'doing'> | undefined;
  // Something in its queue goes first, or is held.
  readonly hasQueue: boolean;
  // Somebody stopped it, and nobody has written to it since.
  readonly isStopped: boolean;
  // Its last turns failed for the same reason, so often that the next one would too.
  readonly keepsFailing: boolean;
}

// Whether a manager can be woken as it stands now (6-director, 3.3). In Needs you it can if it only
// asked something, or if a turn failed. Whatever else stands there has to be put right first, or the
// person has to say that it goes on.
export const mayWake = ({ leads, state, hasQueue, isStopped, keepsFailing }: Stands): boolean => {
  if (!leads || hasQueue || isStopped || state?.doing !== 'none') return false;
  if (state.run === 'finished') return true;
  if (state.run !== 'needs_you') return false;
  return state.why === 'question' || (state.why === 'failed' && !keepsFailing);
};
