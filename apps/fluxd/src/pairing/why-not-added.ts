import { DisputedMemberError } from '../members/disputed-member-error.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { OtherTypeError } from '../members/other-type-error.ts';
import { RemovedMemberError } from '../members/removed-member-error.ts';
import type { WhyEnded } from './pairing-screen.ts';

// What the member list said about a newcomer. Nothing if it is no answer but a fault.
export const whyNotAdded = (error: unknown): WhyEnded | undefined => {
  if (error instanceof OtherTypeError) return 'other_type';
  if (error instanceof RemovedMemberError) return 'removed';
  if (error instanceof DisputedMemberError) return 'in_dispute';
  return error instanceof NotStoredError ? 'not_stored' : undefined;
};
