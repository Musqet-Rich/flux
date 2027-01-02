import type { AccountState } from '@flux/protocol';

import { whenText } from '../list/when-text.ts';

export interface WhyOut {
  // Its payment was refused, and it is not used up.
  isRefused: boolean;
  // `when` is the time that it can be used again. Otherwise it is only tried then.
  isBack: boolean;
  when: string;
}

// Why an account cannot be used now, as its box said it. Nothing if it can, or is signed out.
export const whyOut = (state: AccountState | undefined, now: number): WhyOut | undefined => {
  const until = state?.outUntil ?? 0;
  if (until <= now) return undefined;
  const { why, resets } = state?.out ?? {};
  const isRefused = why === 'billing';
  // A box before 3.0.0-rc.4 says neither why nor whether it knows the time.
  const isBack = !isRefused && (why !== 'limit' || typeof resets === 'number');
  return { isRefused, isBack, when: whenText(until, now) };
};
