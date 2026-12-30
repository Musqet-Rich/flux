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

// These only say that no turn could start. The look before each turn finds out whether one can by now, so
// a wake waits for that like a message does, and nobody has to write to the session for it.
const ofTheLook = new Set<unknown>([
  'sign_in',
  'other_account',
  'no_answer',
  'no_agent',
  'unusable_agent',
]);

// Whether a manager can be woken as it stands now (6-director, 3.3). In Needs you it can if it only
// asked something, if a turn failed, or if none could start. Whatever else stands there has to be put
// right first, or the person has to say that it goes on.
export const mayWake = ({ leads, state, hasQueue, isStopped, keepsFailing }: Stands): boolean => {
  if (!leads || hasQueue || isStopped || state?.doing !== 'none') return false;
  if (state.run === 'finished' || state.run === 'waiting_for_account') return true;
  if (state.run !== 'needs_you') return false;
  if (state.why === 'failed') return !keepsFailing;
  return state.why === 'question' || ofTheLook.has(state.why);
};
